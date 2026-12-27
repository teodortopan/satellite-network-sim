#include "topology/arguments.hpp"

#include <gtest/gtest.h>

#include <cstddef>
#include <cstdlib>
#include <filesystem>
#include <numbers>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "satsim/ground/distance.hpp"
#include "satsim/time/utc_time.hpp"
#include "satsim/topology/link_plan.hpp"
#include "topology/endpoints.hpp"

namespace {

using satsim::topology_app::EndpointModel;
using satsim::topology_app::parse_arguments;
using satsim::topology_app::ParsedArguments;
using satsim::topology_app::RoleFilter;

const std::vector<std::string_view> kRequired = {"--snapshot",   "snap",
                                                 "--ground",     "ground",
                                                 "--cities",     "cities.json",
                                                 "--start",      "2026-11-18T21:15:00",
                                                 "--duration-s", "43200",
                                                 "--step-s",     "15",
                                                 "--pattern",    "three",
                                                 "--model",      "realistic",
                                                 "--out",        "-"};

ParsedArguments parse(const std::vector<std::string_view>& args) { return parse_arguments(args); }

// The required arguments with `extra` appended.
ParsedArguments parse_with(const std::vector<std::string_view>& extra) {
  std::vector<std::string_view> args = kRequired;
  args.insert(args.end(), extra.begin(), extra.end());
  return parse(args);
}

// The required arguments with one option's value replaced.
ParsedArguments parse_replacing(std::string_view option, std::string_view value) {
  std::vector<std::string_view> args = kRequired;
  for (std::size_t i = 0; i + 1 < args.size(); ++i) {
    if (args[i] == option) {
      args[i + 1] = value;
    }
  }
  return parse(args);
}

// The options of arguments that must be valid; the test stops if they are not.
const satsim::topology_app::Options& options_of(const ParsedArguments& p) {
  if (!p.options) {
    ADD_FAILURE() << p.error.value_or("");
    std::abort();
  }
  return *p.options;
}

std::string error_of(const ParsedArguments& p) {
  EXPECT_FALSE(p.options.has_value());
  EXPECT_FALSE(p.help);
  return p.error.value_or("");
}

TEST(TopologyArgumentsTest, RequiredOnlyGivesTheDefaults) {
  const ParsedArguments p = parse(kRequired);
  if (!p.options) {
    FAIL() << p.error.value_or("");
  }
  const auto& o = *p.options;
  EXPECT_EQ(o.snapshot_dir, "snap");
  EXPECT_EQ(o.ground_dir, "ground");
  EXPECT_EQ(o.cities_file, "cities.json");
  EXPECT_EQ(o.start, satsim::time::UtcTime::from_civil({2026, 11, 18, 21, 15, 0.0}));
  EXPECT_EQ(o.duration_ns, 43'200'000'000'000);
  EXPECT_EQ(o.step_ns, 15'000'000'000);
  EXPECT_EQ(o.pattern, satsim::topology::LaserPattern::kThree);
  EXPECT_EQ(o.model, EndpointModel::kRealistic);
  EXPECT_EQ(o.out, "-");
  EXPECT_TRUE(o.shells.empty());
  EXPECT_EQ(o.roles, RoleFilter::kAll);
  EXPECT_FALSE(o.limits.range_cap_km.has_value());
  EXPECT_FALSE(o.limits.sun_exclusion_rad.has_value());
  EXPECT_EQ(o.limits.lock_on_s, 0.0);
  EXPECT_EQ(o.limits.atmosphere_km, 80.0);
  EXPECT_EQ(o.fibre_factor, satsim::ground::kDefaultFibreRouteInflation);
  EXPECT_FALSE(o.mask.high_latitude_allowance);
  EXPECT_EQ(o.serving_rule, satsim::topology::ServingRule::kHighestElevation);
  EXPECT_EQ(o.classification.shells.size(), 4U);
}

TEST(TopologyArgumentsTest, EveryOption) {
  const ParsedArguments p =
      parse_with({"--shells", "43deg,53deg", "--roles", "validation", "--range-cap-km", "2500.5",
                  "--sun-exclusion-deg", "180", "--lock-on-s", "30.25", "--fibre-factor", "1.5",
                  "--high-latitude-mask", "on", "--serving", "highest-elevation"});
  if (!p.options) {
    FAIL() << p.error.value_or("");
  }
  const auto& o = *p.options;
  EXPECT_EQ(o.shells, (std::vector<std::string>{"43deg", "53deg"}));
  EXPECT_EQ(o.roles, RoleFilter::kValidation);
  EXPECT_EQ(o.limits.range_cap_km, 2500.5);
  EXPECT_EQ(o.limits.sun_exclusion_rad, std::numbers::pi);  // Exactly pi: (0, pi] accepts it.
  EXPECT_EQ(o.limits.lock_on_s, 30.25);
  EXPECT_EQ(o.fibre_factor, 1.5);
  EXPECT_TRUE(o.mask.high_latitude_allowance);

  for (const auto& [name, pattern] :
       {std::pair{"three", satsim::topology::LaserPattern::kThree},
        std::pair{"plus-grid", satsim::topology::LaserPattern::kPlusGrid},
        std::pair{"six", satsim::topology::LaserPattern::kSix}}) {
    const ParsedArguments q = parse_replacing("--pattern", name);
    ASSERT_TRUE(q.options.has_value()) << name;
    EXPECT_EQ(options_of(q).pattern, pattern);
  }
  const ParsedArguments best = parse_replacing("--model", "best-case");
  ASSERT_TRUE(best.options.has_value());
  EXPECT_EQ(options_of(best).model, EndpointModel::kBestCase);
  for (const auto& [name, roles] :
       {std::pair{"study", RoleFilter::kStudy}, std::pair{"all", RoleFilter::kAll}}) {
    const ParsedArguments q = parse_with({"--roles", name});
    ASSERT_TRUE(q.options.has_value()) << name;
    EXPECT_EQ(options_of(q).roles, roles);
  }
  const ParsedArguments off = parse_with({"--high-latitude-mask", "off"});
  ASSERT_TRUE(off.options.has_value());
  EXPECT_FALSE(options_of(off).mask.high_latitude_allowance);
  const ParsedArguments sun = parse_with({"--sun-exclusion-deg", "20"});
  ASSERT_TRUE(sun.options.has_value());
  EXPECT_DOUBLE_EQ(options_of(sun).limits.sun_exclusion_rad.value_or(0.0),
                   20.0 * std::numbers::pi / 180.0);
  // The order of the arguments does not matter.
  std::vector<std::string_view> reversed;
  for (std::size_t i = kRequired.size(); i >= 2; i -= 2) {
    reversed.push_back(kRequired[i - 2]);
    reversed.push_back(kRequired[i - 1]);
  }
  EXPECT_TRUE(parse(reversed).options.has_value());
}

TEST(TopologyArgumentsTest, ShellsFileDefersTheShellNamesToTheFile) {
  EXPECT_FALSE(options_of(parse(kRequired)).shells_file.has_value());
  const ParsedArguments p = parse_with({"--shells-file", "ideal.json", "--shells", "ideal,x"});
  const auto& o = options_of(p);
  EXPECT_EQ(o.shells_file.value_or(""), "ideal.json");
  // Not checked against the built-in shells: the file is read when the run is prepared.
  EXPECT_EQ(o.shells, (std::vector<std::string>{"ideal", "x"}));
  EXPECT_EQ(error_of(parse_with({"--shells-file", ""})), "--shells-file is empty");
  EXPECT_EQ(error_of(parse_with({"--shells-file", "f.json", "--shells", "a,a"})),
            "--shells: \"a\" is named twice");
  EXPECT_EQ(error_of(parse_with({"--shells-file", "f.json", "--shells", "a,"})),
            "--shells: \"\" is not a shell");
}

TEST(TopologyArgumentsTest, HelpWinsOverAnyProblem) {
  EXPECT_TRUE(parse({"--bogus", "-h"}).help);
  EXPECT_TRUE(parse({"--help"}).help);
  EXPECT_TRUE(parse_with({"--help"}).help);
  EXPECT_NE(satsim::topology_app::usage().find("usage: topology"), std::string_view::npos);
}

TEST(TopologyArgumentsTest, StructuralRejections) {
  EXPECT_EQ(error_of(parse({})),
            "missing required option(s): --snapshot, --ground, --cities, --start, --duration-s, "
            "--step-s, --pattern, --model, --out");
  std::vector<std::string_view> no_out(kRequired.begin(), kRequired.end() - 2);
  EXPECT_EQ(error_of(parse(no_out)), "missing required option(s): --out");
  EXPECT_EQ(error_of(parse_with({"--bogus", "1"})), "unknown argument \"--bogus\"");
  EXPECT_EQ(error_of(parse_with({"--out", "x"})), "--out given more than once");
  EXPECT_EQ(error_of(parse_with({"--shells"})), "--shells needs a value");
  EXPECT_EQ(error_of(parse_with({"--roles", "--shells", "53deg"})), "--roles needs a value");
  for (const std::string_view path : {"--snapshot", "--ground", "--cities"}) {
    EXPECT_EQ(error_of(parse_replacing(path, "")), std::string(path) + " is empty");
  }
  EXPECT_EQ(error_of(parse_replacing("--out", "")), "--out is empty (use - for standard output)");
}

TEST(TopologyArgumentsTest, ValueRejections) {
  const auto rejected = [](const ParsedArguments& p, std::string_view starts_with) {
    const std::string error = error_of(p);
    EXPECT_EQ(error.substr(0, starts_with.size()), starts_with) << error;
  };
  rejected(parse_replacing("--start", "2026-11-18 21:15:00"),
           "--start \"2026-11-18 21:15:00\" is not a UTC");
  rejected(parse_replacing("--start", "2026-02-30T00:00:00"),
           "--start \"2026-02-30T00:00:00\" is not an existing");
  for (const std::string_view bad : {"-1", "1e3", "x", "1.0000000001", "1000000001"}) {
    rejected(parse_replacing("--duration-s", bad), "--duration-s");
  }
  for (const std::string_view bad : {"0", "0.0", "-15", "15s"}) {
    rejected(parse_replacing("--step-s", bad), "--step-s");
  }
  rejected(parse_replacing("--pattern", "grid"), "--pattern \"grid\" is not three");
  rejected(parse_replacing("--model", "best"), "--model \"best\" is not realistic");
  rejected(parse_with({"--shells", "54deg"}), "--shells: \"54deg\" is not a shell (shells: 53deg");
  rejected(parse_with({"--shells", "53deg,53deg"}), "--shells: \"53deg\" is named twice");
  rejected(parse_with({"--shells", ""}), "--shells: \"\" is not a shell");
  rejected(parse_with({"--shells", "53deg,"}), "--shells: \"\" is not a shell");
  rejected(parse_with({"--roles", "both"}), "--roles \"both\" is not study");
  for (const std::string_view bad : {"0", "-1", "inf", "nan", "x", "1e999"}) {
    rejected(parse_with({"--range-cap-km", bad}), "--range-cap-km");
  }
  for (const std::string_view bad : {"0", "-5", "180.0001", "nan", "x"}) {
    rejected(parse_with({"--sun-exclusion-deg", bad}), "--sun-exclusion-deg");
  }
  for (const std::string_view bad : {"-1", "1e1", "x"}) {
    rejected(parse_with({"--lock-on-s", bad}), "--lock-on-s");
  }
  for (const std::string_view bad : {"0.99", "0", "-2", "inf", "x"}) {
    rejected(parse_with({"--fibre-factor", bad}), "--fibre-factor");
  }
  rejected(parse_with({"--high-latitude-mask", "yes"}), "--high-latitude-mask \"yes\" is not on");
  rejected(parse_with({"--serving", "lowest"}), "--serving \"lowest\" is not highest-elevation");
  // The edges that are accepted.
  EXPECT_TRUE(parse_with({"--fibre-factor", "1"}).options.has_value());
  EXPECT_TRUE(parse_with({"--lock-on-s", "0"}).options.has_value());
  EXPECT_TRUE(parse_replacing("--duration-s", "0").options.has_value());
}

TEST(TopologyArgumentsTest, LinkFileAndMaskOverrides) {
  const ParsedArguments required = parse(kRequired);
  const auto& defaults = options_of(required);
  EXPECT_FALSE(defaults.links_file.has_value());
  EXPECT_FALSE(defaults.links_out.has_value());
  EXPECT_FALSE(defaults.max_lasers.has_value());
  EXPECT_FALSE(defaults.mask.min_elevation_rad.has_value());
  EXPECT_FALSE(defaults.mask.max_ground_range_km.has_value());

  const ParsedArguments files =
      parse_with({"--links-file", "in.csv", "--max-lasers", "4", "--links-out", "out.csv"});
  const auto& f = options_of(files);
  EXPECT_EQ(f.links_file, std::filesystem::path("in.csv"));
  EXPECT_EQ(f.links_out, std::filesystem::path("out.csv"));
  EXPECT_EQ(f.max_lasers, std::optional<std::size_t>(4));
  EXPECT_EQ(options_of(parse_with({"--links-out", "o.csv"})).links_out,
            std::filesystem::path("o.csv"));

  // 40 deg, divided first as for the Sun exclusion: 40 / 180 * pi.
  const ParsedArguments angle = parse_with({"--min-elevation-deg", "40"});
  EXPECT_EQ(options_of(angle).mask.min_elevation_rad,
            std::optional<double>(40.0 / 180.0 * std::numbers::pi));
  EXPECT_EQ(options_of(parse_with({"--min-elevation-deg", "0"})).mask.min_elevation_rad,
            std::optional<double>(0.0));
  EXPECT_TRUE(parse_with({"--min-elevation-deg", "89.999"}).options.has_value());
  const ParsedArguments range = parse_with({"--max-ground-range-km", "1089.686"});
  EXPECT_EQ(options_of(range).mask.max_ground_range_km, std::optional<double>(1089.686));
  EXPECT_TRUE(parse_with({"--max-ground-range-km", "1000", "--high-latitude-mask", "off"}).options);
}

TEST(TopologyArgumentsTest, LinkFileAndMaskOverrideRejections) {
  for (const std::string_view bad : {"-0.001", "90", "91", "nan", "inf", "x", ""}) {
    EXPECT_EQ(
        error_of(parse_with({"--min-elevation-deg", bad})),
        "--min-elevation-deg \"" + std::string(bad) + "\" is not an angle in [0, 90) degrees");
  }
  for (const std::string_view bad : {"0", "-1", "inf", "nan", "x", "1e999"}) {
    EXPECT_EQ(error_of(parse_with({"--max-ground-range-km", bad})),
              "--max-ground-range-km \"" + std::string(bad) +
                  "\" is not a finite number of kilometres > 0");
  }
  EXPECT_EQ(error_of(parse_with({"--min-elevation-deg", "40", "--max-ground-range-km", "1000"})),
            "--min-elevation-deg and --max-ground-range-km cannot be combined");
  EXPECT_EQ(error_of(parse_with({"--min-elevation-deg", "40", "--high-latitude-mask", "on"})),
            "--min-elevation-deg replaces the masks and cannot be combined with "
            "--high-latitude-mask on");
  EXPECT_EQ(error_of(parse_with({"--max-ground-range-km", "9", "--high-latitude-mask", "on"})),
            "--max-ground-range-km replaces the masks and cannot be combined with "
            "--high-latitude-mask on");
  EXPECT_EQ(error_of(parse_with({"--links-file", ""})), "--links-file is empty");
  EXPECT_EQ(error_of(parse_with({"--links-out", ""})), "--links-out is empty");
  for (const std::string_view bad : {"0", "-1", "+3", "1001", "3.0", "x", " 3", ""}) {
    EXPECT_EQ(error_of(parse_with({"--links-file", "f.csv", "--max-lasers", bad})),
              "--max-lasers \"" + std::string(bad) + "\" is not a whole number from 1 to 1000");
  }
  EXPECT_TRUE(parse_with({"--links-file", "f.csv", "--max-lasers", "1000"}).options);
  EXPECT_TRUE(parse_with({"--links-file", "f.csv", "--max-lasers", "1"}).options);
  EXPECT_EQ(error_of(parse_with({"--max-lasers", "4"})),
            "--max-lasers applies only to --links-file");
}

// --threads (shared with the routing and failures programs): 1 without it.
TEST(TopologyArgumentsTest, Threads) {
  EXPECT_EQ(options_of(parse_with({})).threads, 1U);
  EXPECT_EQ(options_of(parse_with({"--threads", "1"})).threads, 1U);
  EXPECT_EQ(options_of(parse_with({"--threads", "256"})).threads, 256U);
  for (const std::string_view bad :
       {"0", "-1", "+3", "257", "4.0", "x", " 3", "3 ", "", "99999999999999999999999"}) {
    EXPECT_EQ(error_of(parse_with({"--threads", bad})),
              "--threads \"" + std::string(bad) + "\" is not a whole number from 1 to 256");
  }
}

// --plan-time (shared with the routing program): any existing UTC time, before or after the
// start; without it, none (the start is the plan time).
TEST(TopologyArgumentsTest, PlanTime) {
  EXPECT_FALSE(options_of(parse(kRequired)).plan_time.has_value());
  const ParsedArguments earlier = parse_with({"--plan-time", "2026-11-18T21:14:00.5"});
  EXPECT_EQ(options_of(earlier).plan_time,
            satsim::time::UtcTime::from_civil({2026, 11, 18, 21, 14, 0.5}));
  EXPECT_TRUE(parse_with({"--plan-time", "2026-11-19T00:00:00"}).options.has_value());
  EXPECT_EQ(error_of(parse_with({"--plan-time", "yesterday"})),
            "--plan-time \"yesterday\" is not a UTC time YYYY-MM-DDTHH:MM:SS[.fffffffff]");
  EXPECT_EQ(error_of(parse_with({"--plan-time", "2026-02-30T00:00:00"})),
            "--plan-time \"2026-02-30T00:00:00\" is not an existing date and time");
  EXPECT_NE(satsim::topology_app::usage().find("--plan-time <UTC>"), std::string_view::npos);
}

}  // namespace
