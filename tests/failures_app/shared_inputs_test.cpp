// What the runs of a batch share (apps/inputs/shared.hpp): the same inputs give the same kept
// value, inputs that differ in anything a value depends on never do, and what is kept equals
// what a run on its own works out.

#include <gtest/gtest.h>

#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <functional>
#include <memory>
#include <numbers>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <variant>
#include <vector>

#include "inputs/inputs.hpp"
#include "inputs/shared.hpp"
#include "satsim/constellation/classification.hpp"
#include "satsim/ground/sites.hpp"
#include "satsim/time/earth_orientation.hpp"
#include "satsim/time/utc_time.hpp"
#include "satsim/topology/geometry.hpp"
#include "satsim/topology/ground_links.hpp"
#include "satsim/topology/link_plan.hpp"
#include "satsim/topology/positions.hpp"
#include "support/synthetic.hpp"
#include "test_support.hpp"
#include "topology_app/fixture.hpp"

namespace {

namespace app = satsim::app;
namespace fs = std::filesystem;
namespace fixture = satsim::topology_app::testing;
using satsim::propagate::testing::ScratchDir;

class SharedInputsTest : public ::testing::Test {
 protected:
  SharedInputsTest() {
    auto sets = satsim::constellation::testing::walker_element_sets(fixture::fixture_shell());
    fixture::write_snapshot(snapshot(), sets);
    // The same satellites, one of them half a degree further along.
    fs::create_directories(other_snapshot());
    sets[7].mean_anomaly_rad += 0.5 * std::numbers::pi / 180.0;
    fixture::write_snapshot(other_snapshot(), sets);
  }

  [[nodiscard]] fs::path snapshot() const { return scratch_.path(); }
  [[nodiscard]] fs::path other_snapshot() const { return scratch_.path() / "other"; }

  [[nodiscard]] app::InputOptions options() const {
    return app::input_options_of(fixture::fixture_options(
        snapshot(), 30, 15, satsim::topology::LaserPattern::kThree, app::EndpointModel::kBestCase));
  }

  [[nodiscard]] static app::Inputs prepare(const app::InputOptions& o, app::SharedInputs* shared) {
    app::InputsOrError prepared = app::prepare_inputs(o, shared);
    if (const auto* error = std::get_if<std::string>(&prepared)) {
      ADD_FAILURE() << *error;
      std::abort();
    }
    return std::move(std::get<app::Inputs>(prepared));
  }

 private:
  ScratchDir scratch_;
};

bool same(const satsim::topology::StepPositions& a, const satsim::topology::StepPositions& b) {
  return a.utc == b.utc && a.position_ecef_km == b.position_ecef_km &&
         a.propagation_error == b.propagation_error && a.failed_count == b.failed_count;
}

// Two runs with the same inputs use one set of steps. A run with another snapshot, plan time,
// configuration or shell choice, one at a time, gets steps of its own, and its shells, planes and
// lasers are those it has without sharing.
TEST_F(SharedInputsTest, RunsWithOtherSatellitesNeverShareSteps) {
  app::SharedInputs shared;
  const app::Inputs first = prepare(options(), &shared);
  ASSERT_NE(first.shared_steps, nullptr);
  app::InputOptions later = options();
  later.start = later.start.plus_seconds(15.0);
  later.plan_time = options().start;
  later.pattern = satsim::topology::LaserPattern::kPlusGrid;
  later.mask.min_elevation_rad = 0.5;
  EXPECT_EQ(prepare(options(), &shared).shared_steps, first.shared_steps);
  EXPECT_EQ(prepare(later, &shared).shared_steps, first.shared_steps);
  EXPECT_EQ(prepare(options(), nullptr).shared_steps, nullptr);

  using Change = std::function<void(app::InputOptions&)>;
  const std::vector<std::pair<std::string, Change>> changes = {
      {"snapshot", [&](app::InputOptions& o) { o.snapshot_dir = other_snapshot(); }},
      {"start", [](app::InputOptions& o) { o.start = o.start.plus_seconds(3600.0); }},
      {"plan time", [](app::InputOptions& o) { o.plan_time = o.start.plus_seconds(1.0); }},
      {"shells", [](app::InputOptions& o) { o.shells = {"53deg"}; }},
      {"shell name",
       [](app::InputOptions& o) { o.classification.shells.front().name = "renamed"; }},
      {"shell band",
       [](app::InputOptions& o) { o.classification.shells.front().max_height_km += 0.125; }},
      {"plane gap",
       [](app::InputOptions& o) {
         o.classification.shells.front().plane_gap_threshold_deg += 0.125;
       }},
      {"group band",
       [](app::InputOptions& o) {
         o.classification.excluded_groups.front().max_height_km += 0.125;
       }},
      {"launch",
       [](app::InputOptions& o) { ++o.classification.last_launch_without_lasers.number; }},
      {"sampling", [](app::InputOptions& o) { ++o.classification.sampling.samples_per_orbit; }},
  };
  for (const auto& [what, change] : changes) {
    SCOPED_TRACE(what);
    app::InputOptions o = options();
    change(o);
    // The first run's network is among the few that are kept when the changed one comes.
    const auto base = prepare(options(), &shared).shared_steps;
    EXPECT_EQ(prepare(options(), &shared).shared_steps, base);
    const app::Inputs run = prepare(o, &shared);
    const app::Inputs own = prepare(o, nullptr);
    EXPECT_NE(run.shared_steps, base);
    EXPECT_EQ(run.plan.links, own.plan.links);
    EXPECT_EQ(run.shell_used, own.shell_used);
    ASSERT_EQ(run.propagators.size(), own.propagators.size());
    const std::optional<satsim::time::EarthOrientation> eop = own.earth_orientation.at(o.start);
    ASSERT_TRUE(eop.has_value());
    const auto kept = run.shared_steps->positions(o.start);
    ASSERT_NE(kept, nullptr);
    EXPECT_TRUE(
        same(*kept, satsim::topology::positions_at(
                        own.propagators, o.start, eop.value_or(satsim::time::EarthOrientation{}))));
  }
  EXPECT_EQ(shared.elements.size(), 2U);
  // Only the latest are kept; a network that was dropped is worked out again.
  EXPECT_EQ(shared.networks.size(), 2U);
  app::InputOptions another = options();
  another.plan_time = another.start.plus_seconds(2.0);
  EXPECT_NE(prepare(another, &shared).shared_steps, nullptr);
  another.plan_time = another.start.plus_seconds(3.0);
  EXPECT_NE(prepare(another, &shared).shared_steps, nullptr);
  const app::Inputs again = prepare(options(), &shared);
  EXPECT_NE(again.shared_steps, first.shared_steps);
  EXPECT_EQ(again.plan.links, first.plan.links);
  EXPECT_EQ(prepare(options(), &shared).shared_steps, again.shared_steps);
}

// The laser plan is kept by pattern and atmosphere.
TEST_F(SharedInputsTest, AnotherPatternOrAtmosphereNeverSharesThePlan) {
  app::SharedInputs shared;
  for (const auto pattern :
       {satsim::topology::LaserPattern::kThree, satsim::topology::LaserPattern::kPlusGrid}) {
    for (const double atmosphere_km : {80.0, 400.0, 80.0}) {
      app::InputOptions o = options();
      o.pattern = pattern;
      o.limits.atmosphere_km = atmosphere_km;
      const app::Inputs run = prepare(o, &shared);
      EXPECT_EQ(run.plan.links, prepare(o, nullptr).plan.links) << atmosphere_km;
      EXPECT_EQ(run.plan.pattern, pattern);
    }
  }
}

// Positions are kept by instant, to the nanosecond; ground links by instant, site list and mask.
TEST_F(SharedInputsTest, AnotherInstantSiteListOrMaskNeverSharesAnEntry) {
  app::SharedInputs shared;
  const app::Inputs run = prepare(options(), &shared);
  app::SharedSteps& steps = *run.shared_steps;
  const satsim::time::UtcTime t = options().start;
  const auto at_t = steps.positions(t);
  EXPECT_EQ(steps.positions(t), at_t);
  const auto just_after = steps.positions(t.plus_seconds(1e-9));
  EXPECT_NE(just_after, at_t);
  EXPECT_FALSE(same(*just_after, *at_t));

  std::vector<satsim::ground::GroundSite> sites;
  sites.reserve(run.cities.size());
  for (const satsim::ground::City& c : run.cities) {
    sites.push_back(c.site);
  }
  satsim::topology::ElevationMaskSettings mask;
  const std::size_t list = steps.site_list(sites, mask);
  EXPECT_EQ(steps.site_list(sites, mask), list);
  EXPECT_EQ(steps.visible(t, list), steps.visible(t, list));

  struct Changed {
    std::string what;
    std::vector<satsim::ground::GroundSite> sites;
    satsim::topology::ElevationMaskSettings mask;
  };
  std::vector<Changed> changed;
  const auto add = [&](std::string what) -> Changed& {
    return changed.emplace_back(Changed{.what = std::move(what), .sites = sites, .mask = mask});
  };
  changed.reserve(8);
  Changed& order = add("order");
  std::swap(order.sites[0], order.sites[1]);
  add("one fewer").sites.pop_back();
  add("a site moved").sites[2] = satsim::ground::make_ground_site(sites[2].name, 48.8, 2.31);
  add("one mask").mask.min_elevation_rad = 0.5;
  add("another mask").mask.min_elevation_rad = 0.6;
  add("ground range").mask.max_ground_range_km = 900.0;
  add("high latitude").mask.high_latitude_allowance = true;
  add("high-latitude limit").mask.high_latitude_limit_rad = 0.7;
  std::vector<std::size_t> lists = {list};
  for (const Changed& c : changed) {
    SCOPED_TRACE(c.what);
    const std::size_t its = steps.site_list(c.sites, c.mask);
    for (const std::size_t other : lists) {
      EXPECT_NE(its, other);
    }
    lists.push_back(its);
    const satsim::topology::GroundVisibility own(c.sites, run.working, c.mask);
    EXPECT_EQ(*steps.visible(t, its), own.at(*at_t));
  }
}

// Only so many instants are kept; what was dropped is worked out again, the same.
TEST_F(SharedInputsTest, DroppedInstantsComeBackTheSame) {
  const app::Inputs run = prepare(options(), nullptr);
  app::SharedSteps steps(run.propagators, run.working, run.earth_orientation, 2);
  const satsim::time::UtcTime t = options().start;
  const auto first = steps.positions(t);
  EXPECT_NE(steps.positions(t.plus_seconds(1.0)), nullptr);
  EXPECT_EQ(steps.positions(t), first);  // Used again, so the other one is dropped next.
  EXPECT_NE(steps.positions(t.plus_seconds(2.0)), nullptr);
  EXPECT_EQ(steps.instants_kept(), 2U);
  EXPECT_EQ(steps.positions(t), first);
  EXPECT_NE(steps.positions(t.plus_seconds(3.0)), nullptr);
  EXPECT_NE(steps.positions(t.plus_seconds(4.0)), nullptr);
  const auto again = steps.positions(t);
  EXPECT_NE(again, first);
  EXPECT_TRUE(same(*again, *first));
  EXPECT_EQ(steps.instants_kept(), 2U);
  // Beyond the Earth-orientation values there is nothing.
  EXPECT_EQ(steps.positions(t.plus_seconds(1e8)), nullptr);
}

}  // namespace
