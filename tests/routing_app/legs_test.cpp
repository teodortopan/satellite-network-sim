// The legs of a route (--legs-out) worked out by hand. Everything lies on the equator or the
// polar axis, so every distance is a difference, a hypotenuse or a round angle:
//
//   sender at longitude 0; satellite 0 is 500 km above it; satellite 1 is on the polar axis,
//   7,000 km from the Earth's centre; satellite 2 is 600 km above longitude 90, where the
//   best case's receiver and the gateway stand; the sender's PoP is at longitude 60 and the
//   destination of the realistic model at longitude 120. The destination has a home PoP of its
//   own, at longitude 0, which no leg of this direction may use.

#include "routing/legs.hpp"

#include <gtest/gtest.h>

#include <Eigen/Core>
#include <cstddef>
#include <optional>
#include <sstream>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "fake.hpp"
#include "inputs/inputs.hpp"
#include "routing/engine.hpp"
#include "routing/graph.hpp"
#include "satsim/ground/home_pop.hpp"
#include "satsim/ground/sites.hpp"
#include "satsim/topology/positions.hpp"

namespace {

namespace app = satsim::app;
namespace ground = satsim::ground;
using satsim::routing_app::GraphLayout;
using satsim::routing_app::Leg;
using satsim::routing_app::LegMeter;
using satsim::routing_app::legs_add_up;
using satsim::routing_app::RouteLegs;
using satsim::routing_app::RouteRow;

constexpr double kEquatorKm = 6378.137;
constexpr double kToleranceKm = 1e-8;
constexpr double kToleranceMs = 1e-10;
constexpr double kFactor = 1.5;

ground::City city(const std::string& name, double longitude_deg) {
  return ground::City{.site = ground::make_ground_site(name, 0.0, longitude_deg),
                      .country = "ZZ",
                      .region = "ZZ",
                      .geofeed_city = "ZZ"};
}

ground::HomePop home(const std::string& code, double longitude_deg) {
  ground::HomePop result;
  result.level = ground::HomePopLevel::kCountry;
  result.pop = ground::Pop{.code = code,
                           .routers = {},
                           .city = code,
                           .country = "ZZ",
                           .coordinates_from = {},
                           .site = ground::make_ground_site(code, 0.0, longitude_deg)};
  return result;
}

struct World {
  app::Inputs inputs;
  satsim::topology::StepPositions positions{
      satsim::routing_app::testing::some_time(), {}, {}, {}, 0};

  explicit World(double destination_longitude_deg) {
    inputs.cities = {city("From", 0.0), city("To", destination_longitude_deg)};
    inputs.home_pops = {home("mine", 60.0), home("other", 0.0)};
    inputs.gateways = {app::GatewaySite{.site = ground::make_ground_site("Far", 0.0, -90.0)},
                       app::GatewaySite{.site = ground::make_ground_site("Near", 0.0, 90.0)}};
    inputs.directions = {app::PairDirection{.from = 0, .to = 1, .role = {}}};
    positions.position_ecef_km = {Eigen::Vector3d(kEquatorKm + 500.0, 0.0, 0.0),
                                  Eigen::Vector3d(0.0, 0.0, 7000.0),
                                  Eigen::Vector3d(0.0, kEquatorKm + 600.0, 0.0), std::nullopt};
  }
};

RouteRow ok_row(std::vector<std::size_t> route) {
  RouteRow row;
  row.ok = true;
  row.route = std::move(route);
  return row;
}

void expect_leg(const std::optional<Leg>& leg, double km, double ms, const char* what) {
  if (!leg) {
    ADD_FAILURE() << what << " is missing";
    return;
  }
  EXPECT_NEAR(leg->km, km, kToleranceKm) << what;
  EXPECT_NEAR(leg->s * 1000.0, ms, kToleranceMs) << what;
}

TEST(RouteLegsTest, BestCaseByHand) {
  const World world(90.0);
  const GraphLayout layout(app::EndpointModel::kBestCase, 4, 2, 2, 1, 0);
  const LegMeter meter(world.inputs, app::EndpointModel::kBestCase, 0.0, kFactor);
  const RouteRow row = ok_row({layout.open_dish(0), 0, 1, 2, layout.receiving_dish(1)});
  const RouteLegs legs = meter.measure(layout, world.positions, row);
  expect_leg(legs.up, 500.0, 1.6678204759907602, "up");
  expect_leg(legs.lasers, 19697.750653861145, 65.70462374294, "lasers");
  expect_leg(legs.down, 600.0, 2.0013845711889124, "down");
  EXPECT_FALSE(legs.cable_to_exit.has_value());
  EXPECT_FALSE(legs.cable_from_exit.has_value());
  EXPECT_NEAR(legs.first_height_km, 500.0, kToleranceKm);
  EXPECT_NEAR(legs.last_height_km, 600.0, kToleranceKm);
  EXPECT_NEAR(legs.sum_s() * 1000.0, 69.37382879011967, kToleranceMs);
}

TEST(RouteLegsTest, RealisticByHand) {
  const World world(120.0);
  const GraphLayout layout(app::EndpointModel::kRealistic, 4, 2, 2, 1, 1);
  const LegMeter meter(world.inputs, app::EndpointModel::kRealistic, 0.0, kFactor);
  const RouteRow row = ok_row({layout.serving_dish(0), 0, 1, 2, layout.gateway(1), layout.end(0)});
  const RouteLegs legs = meter.measure(layout, world.positions, row);
  expect_leg(legs.up, 500.0, 1.6678204759907602, "up");
  expect_leg(legs.lasers, 19697.750653861145, 65.70462374294, "lasers");
  expect_leg(legs.down, 600.0, 2.0013845711889124, "down to the gateway");
  // 30 degrees from the gateway to the sender's PoP, 60 on to the destination.
  expect_leg(legs.cable_to_exit, 3335.8523920389475, 16.69080877297594, "gateway to exit");
  expect_leg(legs.cable_from_exit, 6671.704784077895, 33.38161754595188, "exit to destination");
  EXPECT_NEAR(legs.sum_s() * 1000.0, 119.4462551090475, kToleranceMs);
}

// One satellite: no laser link, so that leg is 0, and the satellite is both first and last.
TEST(RouteLegsTest, NoLaserLink) {
  const World world(0.0);
  const GraphLayout layout(app::EndpointModel::kBestCase, 4, 2, 2, 1, 0);
  const LegMeter meter(world.inputs, app::EndpointModel::kBestCase, 0.0, kFactor);
  const RouteLegs legs = meter.measure(layout, world.positions,
                                       ok_row({layout.open_dish(0), 0, layout.receiving_dish(1)}));
  EXPECT_EQ(legs.lasers.km, 0.0);
  EXPECT_EQ(legs.lasers.s, 0.0);
  EXPECT_EQ(legs.up.km, legs.down.km);
  EXPECT_EQ(legs.first_height_km, legs.last_height_km);
}

// The hop delay: once up, once per laser link, once down, never in a cable or a distance.
TEST(RouteLegsTest, HopDelayIsInTheTimesOfTheRadioAndLaserLinks) {
  const World world(120.0);
  const GraphLayout layout(app::EndpointModel::kRealistic, 4, 2, 2, 1, 1);
  const RouteRow row = ok_row({layout.serving_dish(0), 0, 1, 2, layout.gateway(1), layout.end(0)});
  const RouteLegs without = LegMeter(world.inputs, app::EndpointModel::kRealistic, 0.0, kFactor)
                                .measure(layout, world.positions, row);
  const RouteLegs with = LegMeter(world.inputs, app::EndpointModel::kRealistic, 0.001, kFactor)
                             .measure(layout, world.positions, row);
  EXPECT_NEAR(with.up.s - without.up.s, 0.001, 1e-15);
  EXPECT_NEAR(with.lasers.s - without.lasers.s, 0.002, 1e-15);
  EXPECT_NEAR(with.down.s - without.down.s, 0.001, 1e-15);
  EXPECT_EQ(with.lasers.km, without.lasers.km);
  const auto seconds = [](const std::optional<Leg>& leg) { return leg ? leg->s : -1.0; };
  EXPECT_GT(seconds(with.cable_to_exit), 0.0);
  EXPECT_EQ(seconds(with.cable_to_exit), seconds(without.cable_to_exit));
  EXPECT_GT(seconds(with.cable_from_exit), 0.0);
  EXPECT_EQ(seconds(with.cable_from_exit), seconds(without.cable_from_exit));
}

// Every value under its own column: each is a number no other column has.
TEST(RouteLegsTest, EveryValueIsUnderItsColumn) {
  World world(90.0);
  world.inputs.directions[0].great_circle_km = 11.0;
  world.inputs.directions[0].lower_bound_s = 0.75;
  const RouteLegs legs{.up = Leg{.km = 1.0, .s = 0.125},
                       .lasers = Leg{.km = 2.0, .s = 0.25},
                       .down = Leg{.km = 3.0, .s = 0.375},
                       .cable_to_exit = Leg{.km = 4.0, .s = 0.5},
                       .cable_from_exit = Leg{.km = 5.0, .s = 0.625},
                       .first_height_km = 6.0,
                       .last_height_km = 7.0};
  // The fibre factor at which light needs 1 s for the 11 km.
  constexpr double kSlow = 299'792.458 / 11.0;
  const LegMeter meter(world.inputs, app::EndpointModel::kRealistic, 0.0, kSlow);
  std::string line;
  meter.append_row(line, "T", "S", ok_row({}), legs);
  std::string named;
  std::istringstream values(line.substr(0, line.find('\n')));
  for (const std::string_view column : satsim::routing_app::kLegsColumns) {
    std::string value;
    std::getline(values, value, ',');
    named += std::string(column) + "=" + value + " ";
  }
  EXPECT_TRUE(values.eof());
  EXPECT_EQ(named,
            "utc=T from=From to=To model=realistic strategy=S up_km=1 up_ms=125 lasers_km=2 "
            "lasers_ms=250 down_km=3 down_ms=375 cable_to_exit_km=4 cable_to_exit_ms=500 "
            "cable_from_exit_km=5 cable_from_exit_ms=625 first_height_km=6 last_height_km=7 "
            "straight_km=11 straight_light_ms=750 straight_cable_ms=1000 ");
}

TEST(RouteLegsTest, TheSumMustBeTheRoutesDelay) {
  World world(90.0);
  const GraphLayout layout(app::EndpointModel::kBestCase, 4, 2, 2, 1, 0);
  const LegMeter meter(world.inputs, app::EndpointModel::kBestCase, 0.0, kFactor);
  RouteRow row = ok_row({layout.open_dish(0), 0, 1, 2, layout.receiving_dish(1)});
  const RouteLegs legs = meter.measure(layout, world.positions, row);
  row.delay_s = legs.sum_s();
  EXPECT_TRUE(legs_add_up(legs, row));
  row.delay_s += 0.9e-12;
  EXPECT_TRUE(legs_add_up(legs, row));
  row.delay_s += 0.2e-12;
  EXPECT_FALSE(legs_add_up(legs, row));
  row.delay_s = legs.sum_s() - 1.1e-12;
  EXPECT_FALSE(legs_add_up(legs, row));
  // A satellite without a position, or a realistic route without a gateway, never passes.
  const RouteRow lost = ok_row({layout.open_dish(0), 0, 3, 2, layout.receiving_dish(1)});
  EXPECT_FALSE(legs_add_up(meter.measure(layout, world.positions, lost), lost));
  const LegMeter realistic(world.inputs, app::EndpointModel::kRealistic, 0.0, kFactor);
  EXPECT_FALSE(legs_add_up(realistic.measure(layout, world.positions, row), row));
}

}  // namespace
