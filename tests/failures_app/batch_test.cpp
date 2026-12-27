// Many runs in one process (failures --batch) against the same runs one by one, on the topology
// program's synthetic snapshot and small ground fixture: every file, summary and exit status
// the same to the byte, whatever the other runs of the batch are and however they end.

#include "failures/batch.hpp"

#include <gtest/gtest.h>

#include <cstddef>
#include <filesystem>
#include <fstream>
#include <map>
#include <nlohmann/json.hpp>
#include <span>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>
#include <variant>
#include <vector>

#include "failures/run.hpp"
#include "support/synthetic.hpp"
#include "test_support.hpp"
#include "topology_app/fixture.hpp"

namespace {

namespace fs = std::filesystem;
namespace fixture = satsim::topology_app::testing;
namespace fa = satsim::failures_app;
using satsim::propagate::testing::parse_csv;
using satsim::propagate::testing::read_file;
using satsim::propagate::testing::ScratchDir;
using satsim::propagate::testing::write_file;

constexpr std::string_view kFailureHeader =
    "kind,norad_cat_id_a,norad_cat_id_b,gateway,start_utc,length_s\n";

// A run's settings, with the ones most tests keep.
struct Setting {
  std::string name;
  std::string model = "best-case";
  std::string pattern = "three";
  std::string start = std::string(fixture::kStart);
  fs::path cities = fixture::kCities;
  /// Empty: no failure file.
  fs::path failures = "";
  std::string reactions = "planner,local-repair,flooding";
  /// More arguments, separated by spaces.
  const char* more = "";
};

class BatchTest : public ::testing::Test {
 protected:
  BatchTest() {
    fixture::write_snapshot(
        dir(), satsim::constellation::testing::walker_element_sets(fixture::fixture_shell()));
  }

  [[nodiscard]] const fs::path& dir() const { return scratch_.path(); }

  /// Two of the fixture's cities and their pair.
  [[nodiscard]] fs::path two_cities() const {
    const fs::path path = dir() / "two_cities.json";
    write_file(path, R"({"cities": [
      {"name": "Beta", "country": "US", "region": "US-IL", "geofeed_city": "Beta",
       "lat": 42.0, "lon": -88.0},
      {"name": "Alpha", "country": "US", "region": "US-NY", "geofeed_city": "Alpha",
       "lat": 40.0, "lon": -75.0}],
      "pairs": [{"from": "Beta", "to": "Alpha", "role": "study", "why": "the other way"}]})");
    return path;
  }

  /// A failure file: the first satellite of the first best-case route 5 s after the start of a run
  /// without failures, from then on.
  [[nodiscard]] fs::path one_failure() const {
    const fa::BatchRun clean = run({.name = "clean"});
    EXPECT_EQ(alone(clean).status, 0);
    std::string first;
    for (const std::vector<std::string>& row : parse_csv(read_file(dir() / "clean.routes.csv"))) {
      if (row[0] == "2026-11-18T12:00:05" && row[7] == "ok" && first.empty()) {
        first = row[13];
      }
    }
    EXPECT_FALSE(first.empty());
    const fs::path path = dir() / "failures.csv";
    write_file(path,
               std::string(kFailureHeader) + "satellite," + first + ",,,2026-11-18T12:00:05,\n");
    return path;
  }

  /// Every file named after the setting, in the scratch directory.
  [[nodiscard]] fa::BatchRun run(const Setting& s) const {
    const fs::path stem = dir() / s.name;
    const auto file = [&](std::string_view what) {
      return stem.string() + "." + std::string(what);
    };
    fa::BatchRun result{.arguments = {"--snapshot",   dir().string(),
                                      "--ground",     fixture::kGroundDir.string(),
                                      "--cities",     s.cities.string(),
                                      "--start",      s.start,
                                      "--duration-s", "15",
                                      "--step-s",     "5",
                                      "--plan-time",  std::string(fixture::kStart),
                                      "--pattern",    s.pattern,
                                      "--model",      s.model,
                                      "--strategies", "lowest-delay",
                                      "--replan-s",   "15",
                                      "--planner",    "whole-interval",
                                      "--reactions",  s.reactions,
                                      "--out",        file("routes.csv")},
                        .summary = file("summary.txt"),
                        .status = file("status")};
    for (const std::string what : {"drops", "events", "facts", "floods", "measures", "network"}) {
      result.arguments.insert(result.arguments.end(), {"--" + what + "-out", file(what + ".csv")});
    }
    if (!s.failures.empty()) {
      result.arguments.insert(result.arguments.end(), {"--failures", s.failures.string()});
    }
    std::istringstream more(s.more);
    for (std::string argument; more >> argument;) {
      result.arguments.push_back(argument);
    }
    return result;
  }

  struct Result {
    int status = 0;
    /// By file name: every file the run left, and its standard output and error as summary.txt.
    std::map<std::string, std::string> files;
  };

  /// The run on its own.
  [[nodiscard]] Result alone(const fa::BatchRun& r) const {
    const std::vector<std::string_view> arguments(r.arguments.begin(), r.arguments.end());
    std::ostringstream out;
    std::ostringstream err;
    const int status = fa::run_main(arguments, out, err);
    write_file(r.summary, out.str() + err.str());
    return {.status = status, .files = files_of(r)};
  }

  /// The files named after the run, without its status file.
  [[nodiscard]] std::map<std::string, std::string> files_of(const fa::BatchRun& r) const {
    const std::string stem = r.summary.stem().stem().string() + ".";
    std::map<std::string, std::string> files;
    for (const fs::directory_entry& entry : fs::directory_iterator(dir())) {
      const std::string name = entry.path().filename().string();
      if (name.starts_with(stem) && entry.path() != r.status) {
        files[name] = read_file(entry.path());
      }
    }
    return files;
  }

  /// Runs every run alone, removes what it left, runs them as one batch and compares.
  void expect_batch_equals_single_runs(const std::vector<fa::BatchRun>& runs,
                                       const std::vector<int>& expected_status) const {
    std::vector<Result> single;
    for (const fa::BatchRun& r : runs) {
      single.push_back(alone(r));
      for (const auto& [name, content] : single.back().files) {
        fs::remove(dir() / name);
      }
    }
    std::ostringstream out;
    std::ostringstream err;
    const int status = fa::run_batch(runs, out, err);
    EXPECT_EQ(err.str(), "");
    bool all_passed = true;
    std::istringstream lines(out.str());
    for (std::size_t i = 0; i < runs.size(); ++i) {
      SCOPED_TRACE(runs[i].summary);
      EXPECT_EQ(single[i].status, expected_status.at(i));
      all_passed = all_passed && single[i].status == 0;
      const std::map<std::string, std::string> files = files_of(runs[i]);
      ASSERT_EQ(files.size(), single[i].files.size());
      for (const auto& [name, content] : single[i].files) {
        EXPECT_TRUE(files.contains(name) && files.at(name) == content) << name;
      }
      std::string line;
      ASSERT_TRUE(std::getline(lines, line));
      const nlohmann::json told = nlohmann::json::parse(line);
      EXPECT_EQ(told.at("run"), i);
      EXPECT_EQ(told.at("exit"), single[i].status);
      ASSERT_TRUE(runs[i].status.has_value());
      const nlohmann::json written =
          nlohmann::json::parse(read_file(runs[i].status.value_or(fs::path())));
      EXPECT_EQ(written.at("exit"), single[i].status);
      EXPECT_EQ(written.at("wall_s"), told.at("wall_s"));
    }
    EXPECT_EQ(status, all_passed ? 0 : 1);
  }

 private:
  ScratchDir scratch_;
};

// Runs that differ in everything the shared values depend on, among them runs that fail before
// and after others: the model, the city list, the start (overlapping windows), the pattern, the
// ground mask, the plan time, the reactions; with a failure and without.
TEST_F(BatchTest, MixedBatchEqualsSingleRunsByteForByte) {
  const fs::path failures = one_failure();
  const fs::path cities = two_cities();
  const std::string later = "2026-11-18T12:00:05";
  std::vector<fa::BatchRun> runs = {
      run({.name = "a", .failures = failures}),
      run({.name = "b", .model = "realistic", .failures = failures}),
      run({.name = "bad-arguments", .model = "worst-case"}),
      run({.name = "c", .cities = cities, .failures = failures}),
      run({.name = "no-failure-file", .failures = dir() / "missing.csv"}),
      run({.name = "d", .model = "realistic", .pattern = "plus-grid", .start = later}),
      run({.name = "e"}),
      run({.name = "f", .model = "realistic", .more = "--min-elevation-deg 35"}),
      run({.name = "g",
           .failures = failures,
           .more = "--repoint on --acquisition-s 2 --sun-exclusion-deg 40"}),
      run({.name = "h", .model = "realistic", .cities = cities, .reactions = "planner"}),
      run({.name = "i", .failures = failures}),
  };
  // Another plan time: other shells, planes and lasers for the same instants.
  runs.push_back(run({.name = "j"}));
  for (std::string& a : runs.back().arguments) {
    if (&a != &runs.back().arguments.front() && *(&a - 1) == "--plan-time") {
      a = "2026-11-18T18:00:00";
    }
  }
  expect_batch_equals_single_runs(runs, {0, 0, 2, 0, 2, 0, 0, 0, 0, 0, 0, 0});
  // The failure is felt, so a run that got another's result would show.
  EXPECT_NE(read_file(dir() / "a.events.csv"), read_file(dir() / "e.events.csv"));
  EXPECT_NE(read_file(dir() / "f.routes.csv"), read_file(dir() / "b.routes.csv"));
}

// The kept positions and ground links are worked out by the threads of the run that comes first.
TEST_F(BatchTest, AnyNumberOfThreadsInABatchGivesTheSameBytes) {
  const std::string later = "2026-11-18T12:00:10";
  expect_batch_equals_single_runs(
      {run({.name = "a", .model = "realistic", .more = "--threads 4"}),
       run({.name = "b", .more = "--threads 2"}),
       run({.name = "c", .model = "realistic", .start = later}),
       run({.name = "d", .model = "realistic", .start = later, .more = "--threads 7"})},
      {0, 0, 0, 0});
}

// A run whose routes go to standard output (--out -): the summary file holds them, then what the
// program writes to standard error.
TEST_F(BatchTest, RoutesOnStandardOutputGoToTheSummaryFile) {
  fa::BatchRun r = run({.name = "a"});
  for (std::string& a : r.arguments) {
    if (a.ends_with("routes.csv")) {
      a = "-";
    }
  }
  expect_batch_equals_single_runs({r}, {0});
  EXPECT_TRUE(read_file(r.summary).starts_with("utc,from,to,"));
}

// A failed run stops nothing: the runs after it are done, and the batch says so.
TEST_F(BatchTest, AFailedRunDoesNotStopTheOthers) {
  std::vector<fa::BatchRun> runs = {
      run({.name = "bad", .model = "worst-case"}),
      run({.name = "unwritable"}),
      run({.name = "good"}),
  };
  runs[1].summary = dir() / "no-such-directory" / "summary.txt";
  std::ostringstream out;
  std::ostringstream err;
  EXPECT_EQ(fa::run_batch(runs, out, err), 1);
  EXPECT_NE(err.str().find("no-such-directory"), std::string::npos) << err.str();
  EXPECT_TRUE(read_file(dir() / "bad.status").starts_with("{\"exit\": 2, "));
  EXPECT_TRUE(read_file(dir() / "unwritable.status").starts_with("{\"exit\": 2, "));
  EXPECT_TRUE(read_file(dir() / "good.status").starts_with("{\"exit\": 0, "));
  EXPECT_NE(read_file(dir() / "good.summary.txt").find("  checks: PASSED"), std::string::npos);
}

// So does an exception: its text is in the summary, as main() writes it.
TEST_F(BatchTest, ARunThatThrowsDoesNotStopTheOthers) {
  const std::vector<fa::BatchRun> runs = {run({.name = "thrown"}), run({.name = "good"})};
  std::ostringstream out;
  std::ostringstream err;
  const fa::BatchHooks hooks{.before_run =
                                 [](std::size_t i) {
                                   if (i == 0) {
                                     throw std::runtime_error("no luck");
                                   }
                                 },
                             .after_status = {}};
  EXPECT_EQ(fa::run_batch(runs, out, err, hooks), 1);
  EXPECT_EQ(read_file(dir() / "thrown.summary.txt"), "failures: no luck\n");
  EXPECT_TRUE(read_file(dir() / "thrown.status").starts_with("{\"exit\": 2, "));
  EXPECT_TRUE(read_file(dir() / "good.status").starts_with("{\"exit\": 0, "));
}

// Whenever a status file is there, every other file of the run is complete: also the status of
// an earlier run under the same name is gone while the run is going on.
TEST_F(BatchTest, TheStatusIsWrittenAfterEveryOtherFile) {
  const fa::BatchRun r = run({.name = "a"});
  const Result expected = alone(r);
  for (const auto& [name, content] : expected.files) {
    write_file(dir() / name, "old");
  }
  write_file(dir() / "a.status", "old");
  bool older_gone = false;
  std::size_t calls = 0;
  std::map<std::string, std::string> seen;
  std::string status;
  std::ostringstream out;
  std::ostringstream err;
  EXPECT_EQ(fa::run_batch(
                std::span(&r, 1), out, err,
                {.before_run = [&](std::size_t) { older_gone = !fs::exists(dir() / "a.status"); },
                 .after_status =
                     [&](std::size_t i) {
                       EXPECT_EQ(i, 0U);
                       ++calls;
                       seen = files_of(r);
                       status = read_file(r.status.value_or(fs::path()));
                     }}),
            0);
  EXPECT_TRUE(older_gone);
  EXPECT_EQ(calls, 1U);
  EXPECT_TRUE(seen == expected.files);
  EXPECT_TRUE(status.starts_with("{\"exit\": 0, "));

  // A run that cannot write its status has failed.
  fs::create_directories(dir() / "a.status.unfinished");
  EXPECT_EQ(fa::run_batch(std::span(&r, 1), out, err), 1);
  EXPECT_FALSE(fs::exists(dir() / "a.status"));
  EXPECT_NE(err.str().find("a.status"), std::string::npos);
}

// The program: --batch FILE alone; the file's faults are named and nothing is run.
TEST_F(BatchTest, TheBatchFileAndItsRefusals) {
  const auto program = [](const std::vector<std::string>& arguments, std::string* err_text) {
    const std::vector<std::string_view> views(arguments.begin(), arguments.end());
    std::ostringstream out;
    std::ostringstream err;
    const int status = fa::program_main(views, out, err);
    *err_text = err.str() + out.str();
    return status;
  };
  const fs::path file = dir() / "batch.json";
  const fa::BatchRun r = run({.name = "a"});
  std::string text;
  nlohmann::json entry = {{"arguments", r.arguments}, {"summary", r.summary.string()}};
  write_file(file, nlohmann::json::array({entry}).dump());
  EXPECT_EQ(program({"--batch", file.string()}, &text), 0) << text;
  EXPECT_TRUE(text.starts_with("{\"run\": 0, \"exit\": 0, ")) << text;
  EXPECT_NE(read_file(r.summary).find("  checks: PASSED"), std::string::npos);
  EXPECT_FALSE(fs::exists(dir() / "a.status"));

  // A batch inside a batch is an unknown option of that run.
  nlohmann::json nested = entry;
  nested["arguments"] = {"--batch", file.string()};
  write_file(dir() / "nested.json", nlohmann::json::array({nested}).dump());
  EXPECT_EQ(program({"--batch", (dir() / "nested.json").string()}, &text), 1);
  EXPECT_NE(read_file(r.summary).find("--batch"), std::string::npos);

  fs::remove(r.summary);
  const std::vector<std::pair<std::string, std::string>> bad = {
      {"[", "not valid JSON"},
      {"[]", "at least one run"},
      {"{}", "must be a list"},
      {"[1]", "run 1: not an object"},
      {R"([{"arguments": [], "summary": "s", "sumary": "t"}])", "unknown key \"sumary\""},
      {R"([{"arguments": [1], "summary": "s"}])", "\"arguments\" must be a list of strings"},
      {R"([{"summary": "s"}])", "\"arguments\" must be a list of strings"},
      {R"([{"arguments": []}])", "\"summary\" must be a path"},
      {R"([{"arguments": [], "summary": ""}])", "\"summary\" must be a path"},
      {R"([{"arguments": [], "summary": "s", "status": 3}])", "\"status\" must be a path"},
  };
  for (const auto& [content, message] : bad) {
    write_file(file, content);
    EXPECT_EQ(program({"--batch", file.string()}, &text), 2) << content;
    EXPECT_NE(text.find(message), std::string::npos) << content << ": " << text;
  }
  // One bad run, and the good one before it is not run either.
  write_file(file, nlohmann::json::array({entry, 1}).dump());
  EXPECT_EQ(program({"--batch", file.string()}, &text), 2);
  EXPECT_NE(text.find("run 2: not an object"), std::string::npos) << text;
  EXPECT_FALSE(fs::exists(r.summary));

  EXPECT_EQ(program({"--batch", (dir() / "missing.json").string()}, &text), 2);
  EXPECT_EQ(program({"--batch"}, &text), 2);
  EXPECT_EQ(program({"--batch", file.string(), "--threads", "2"}, &text), 2);
  EXPECT_NE(text.find("--batch takes one file"), std::string::npos) << text;
  EXPECT_EQ(program({"--batch", "--help"}, &text), 0);
  EXPECT_NE(text.find("failures --batch <file>"), std::string::npos);
}

}  // namespace
