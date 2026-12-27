#include "failures/batch.hpp"

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <exception>
#include <filesystem>
#include <fstream>
#include <functional>
#include <ios>
#include <nlohmann/json.hpp>
#include <optional>
#include <ostream>
#include <span>
#include <sstream>
#include <string>
#include <string_view>
#include <system_error>
#include <utility>
#include <variant>
#include <vector>

#include "common/csv.hpp"
#include "failures/run.hpp"
#include "inputs/shared.hpp"

namespace satsim::failures_app {

namespace {

namespace fs = std::filesystem;
using nlohmann::json;

constexpr std::string_view kBatchOption = "--batch";

// The path under `key`, or what is wrong with it.
std::variant<fs::path, std::string> path_of(const json& run, const char* key) {
  const auto it = run.find(key);
  if (it == run.end() || !it->is_string() || it->get<std::string>().empty()) {
    return "\"" + std::string(key) + "\" must be a path";
  }
  return fs::path(it->get<std::string>());
}

std::variant<BatchRun, std::string> read_run(const json& run) {
  if (!run.is_object()) {
    return std::string("not an object");
  }
  for (const auto& [key, value] : run.items()) {
    if (key != "arguments" && key != "summary" && key != "status") {
      return "unknown key \"" + key + "\"";
    }
  }
  BatchRun result{.arguments = {}, .summary = {}};
  const auto arguments = run.find("arguments");
  if (arguments == run.end() || !arguments->is_array() ||
      !std::all_of(arguments->begin(), arguments->end(),
                   [](const json& a) { return a.is_string(); })) {
    return std::string("\"arguments\" must be a list of strings");
  }
  result.arguments = arguments->get<std::vector<std::string>>();
  std::variant<fs::path, std::string> summary = path_of(run, "summary");
  if (auto* error = std::get_if<std::string>(&summary)) {
    return std::move(*error);
  }
  result.summary = std::move(std::get<fs::path>(summary));
  if (run.contains("status")) {
    std::variant<fs::path, std::string> status = path_of(run, "status");
    if (auto* error = std::get_if<std::string>(&status)) {
      return std::move(*error);
    }
    result.status = std::move(std::get<fs::path>(status));
  }
  return result;
}

// One run, with its standard output and error in run.summary; its exit status. As main() does,
// an exception is a failed run with a message.
int run_one(const BatchRun& run, app::SharedInputs& shared, std::ostream& batch_err,
            const std::function<void()>& before_run) {
  std::ofstream summary(run.summary, std::ios::binary | std::ios::trunc);
  if (!summary.is_open()) {
    batch_err << "failures: cannot open " << run.summary.string() << " for writing\n";
    return 2;
  }
  std::ostringstream err;
  int status = 2;
  try {
    before_run();
    const std::vector<std::string_view> arguments(run.arguments.begin(), run.arguments.end());
    status = run_main(arguments, summary, err, {}, &shared);
  } catch (const std::exception& e) {
    err << "failures: " << e.what() << '\n';
  }
  summary << err.str();
  summary.close();
  if (!summary) {
    batch_err << "failures: cannot write " << run.summary.string() << '\n';
    return 2;
  }
  return status;
}

// Written beside the path and then renamed, so a status file is never there half written.
bool write_status(const fs::path& path, const std::string& text) {
  fs::path unfinished = path;
  unfinished += ".unfinished";
  {
    std::ofstream file(unfinished, std::ios::binary | std::ios::trunc);
    file << text;
    file.close();
    if (!file) {
      return false;
    }
  }
  std::error_code ec;
  fs::rename(unfinished, path, ec);
  return !ec;
}

}  // namespace

BatchOrError read_batch_file(const fs::path& path) {
  std::ifstream file(path, std::ios::binary);
  if (!file.is_open()) {
    return path.string() + ": cannot be opened";
  }
  const json list = json::parse(file, nullptr, false);
  if (list.is_discarded()) {
    return path.string() + ": not valid JSON";
  }
  if (!list.is_array() || list.empty()) {
    return path.string() + ": must be a list of at least one run";
  }
  std::vector<BatchRun> runs;
  runs.reserve(list.size());
  for (const json& item : list) {
    std::variant<BatchRun, std::string> run = read_run(item);
    if (const auto* error = std::get_if<std::string>(&run)) {
      return path.string() + ": run " + std::to_string(runs.size() + 1) + ": " + *error;
    }
    runs.push_back(std::move(std::get<BatchRun>(run)));
  }
  return runs;
}

int run_batch(std::span<const BatchRun> runs, std::ostream& out, std::ostream& err,
              const BatchHooks& hooks) {
  app::SharedInputs shared;
  bool all_passed = true;
  for (std::size_t i = 0; i < runs.size(); ++i) {
    const BatchRun& run = runs[i];
    const auto began = std::chrono::steady_clock::now();
    if (run.status) {
      std::error_code ec;
      fs::remove(*run.status, ec);
    }
    int status = run_one(run, shared, err, [&] {
      if (hooks.before_run) {
        hooks.before_run(i);
      }
    });
    const std::chrono::duration<double> wall = std::chrono::steady_clock::now() - began;
    const auto record = [&] {
      return "\"exit\": " + std::to_string(status) +
             ", \"wall_s\": " + app::fixed(wall.count(), 1) + "}";
    };
    if (run.status && !write_status(*run.status, "{" + record())) {
      err << "failures: cannot write " << run.status->string() << '\n';
      status = 2;
    }
    if (hooks.after_status) {
      hooks.after_status(i);
    }
    all_passed = all_passed && status == 0;
    out << "{\"run\": " << i << ", " << record() << '\n' << std::flush;
  }
  return all_passed ? 0 : 1;
}

int program_main(std::span<const std::string_view> args, std::ostream& out, std::ostream& err) {
  const bool help = std::any_of(args.begin(), args.end(),
                                [](std::string_view a) { return a == "--help" || a == "-h"; });
  if (help || std::find(args.begin(), args.end(), kBatchOption) == args.end()) {
    return run_main(args, out, err);
  }
  if (args.size() != 2 || args.front() != kBatchOption || args.back().empty()) {
    err << "failures: --batch takes one file and no other option (each run's options are in it)\n"
        << "Run 'failures --help' for usage.\n";
    return 2;
  }
  const BatchOrError batch = read_batch_file(fs::path(args.back()));
  if (const auto* error = std::get_if<std::string>(&batch)) {
    err << "failures: --batch " << *error << '\n';
    return 2;
  }
  return run_batch(std::get<std::vector<BatchRun>>(batch), out, err);
}

}  // namespace satsim::failures_app
