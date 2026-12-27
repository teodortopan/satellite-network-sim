#include "routing/legs.hpp"

#include <Eigen/Core>
#include <cmath>
#include <cstddef>
#include <limits>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "common/csv.hpp"
#include "inputs/inputs.hpp"
#include "routing/engine.hpp"
#include "routing/graph.hpp"
#include "satsim/core/physical_constants.hpp"
#include "satsim/frames/geodetic.hpp"
#include "satsim/ground/distance.hpp"
#include "satsim/ground/sites.hpp"
#include "satsim/topology/positions.hpp"

namespace satsim::routing_app {

namespace {

constexpr double kMsPerS = 1000.0;
constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();

Eigen::Vector3d position_or_nan(const topology::StepPositions& positions, std::size_t satellite) {
  const auto& p = positions.position_ecef_km.at(satellite);
  return p ? *p : Eigen::Vector3d::Constant(kNaN);
}

void append_number(std::string& line, double value) {
  line.push_back(',');
  app::append_double(line, value);
}

void append_leg(std::string& line, const std::optional<Leg>& leg) {
  if (!leg) {
    line.append(",,");
    return;
  }
  append_number(line, leg->km);
  append_number(line, leg->s * kMsPerS);
}

}  // namespace

double RouteLegs::sum_s() const noexcept {
  double sum = up.s + lasers.s + down.s;
  for (const std::optional<Leg>& cable : {cable_to_exit, cable_from_exit}) {
    if (cable) {
      sum += cable->s;
    }
  }
  return sum;
}

RouteLegs LegMeter::measure(const GraphLayout& layout, const topology::StepPositions& positions,
                            const RouteRow& row) const {
  const app::PairDirection& pd = inputs_->directions.at(row.direction);
  const bool realistic = model_ == EndpointModel::kRealistic;
  const ground::GroundSite& sender = inputs_->cities.at(pd.from).site;
  const ground::GroundSite& destination = inputs_->cities.at(pd.to).site;
  std::vector<std::size_t> satellites;
  // Where the last satellite sends the traffic down: the gateway, or the receiving dish.
  const ground::GroundSite* landing = realistic ? nullptr : &destination;
  for (const std::size_t node : row.route) {
    const NodeMeaning m = layout.meaning(node);
    if (m.kind == NodeKind::kSatellite) {
      satellites.push_back(m.index);
    } else if (m.kind == NodeKind::kGateway) {
      landing = &inputs_->gateways.at(m.index).site;
    }
  }
  const auto& pop = inputs_->home_pops.at(pd.from).pop;
  const ground::GroundSite* exit = realistic && pop ? &pop->site : nullptr;
  const Leg unknown{.km = kNaN, .s = kNaN};
  RouteLegs legs{.up = unknown,
                 .lasers = unknown,
                 .down = unknown,
                 .cable_to_exit = std::nullopt,
                 .cable_from_exit = std::nullopt,
                 .first_height_km = kNaN,
                 .last_height_km = kNaN};
  if (satellites.empty() || landing == nullptr || (realistic && exit == nullptr)) {
    return legs;
  }
  // Through space: at the speed of light in a vacuum, plus the hop delay.
  const auto through_space = [&](const Eigen::Vector3d& a, const Eigen::Vector3d& b) {
    const double km = (b - a).norm();
    return Leg{.km = km, .s = km / kSpeedOfLightVacuumKmPerS + hop_delay_s_};
  };
  const auto through_cable = [&](const ground::GroundSite& a, const ground::GroundSite& b) {
    const double km = ground::great_circle_distance_on_mean_sphere_km(a, b);
    return Leg{.km = km, .s = ground::fibre_delay_s(km, fibre_factor_)};
  };
  const Eigen::Vector3d first = position_or_nan(positions, satellites.front());
  const Eigen::Vector3d last = position_or_nan(positions, satellites.back());
  legs.up = through_space(sender.position_ecef_km, first);
  legs.lasers = Leg{};
  for (std::size_t i = 1; i < satellites.size(); ++i) {
    const Leg hop = through_space(position_or_nan(positions, satellites[i - 1]),
                                  position_or_nan(positions, satellites[i]));
    legs.lasers.km += hop.km;
    legs.lasers.s += hop.s;
  }
  legs.down = through_space(last, landing->position_ecef_km);
  if (exit != nullptr) {
    legs.cable_to_exit = through_cable(*landing, *exit);
    legs.cable_from_exit = through_cable(*exit, destination);
  }
  legs.first_height_km = frames::ecef_to_geodetic(first).height_km;
  legs.last_height_km = frames::ecef_to_geodetic(last).height_km;
  return legs;
}

void LegMeter::append_row(std::string& line, std::string_view time_text,
                          std::string_view strategy_name, const RouteRow& row,
                          const RouteLegs& legs) const {
  const app::PairDirection& pd = inputs_->directions.at(row.direction);
  line.append(time_text);
  line.push_back(',');
  app::append_csv_field(line, inputs_->cities.at(pd.from).site.name);
  line.push_back(',');
  app::append_csv_field(line, inputs_->cities.at(pd.to).site.name);
  line.push_back(',');
  line.append(app::name_of(model_));
  line.push_back(',');
  line.append(strategy_name);
  append_leg(line, legs.up);
  append_leg(line, legs.lasers);
  append_leg(line, legs.down);
  append_leg(line, legs.cable_to_exit);
  append_leg(line, legs.cable_from_exit);
  append_number(line, legs.first_height_km);
  append_number(line, legs.last_height_km);
  append_number(line, pd.great_circle_km);
  append_number(line, pd.lower_bound_s * kMsPerS);
  append_number(line, ground::fibre_delay_s(pd.great_circle_km, fibre_factor_) * kMsPerS);
  line.push_back('\n');
}

bool legs_add_up(const RouteLegs& legs, const RouteRow& row) noexcept {
  // Written so that NaN fails.
  return std::abs(legs.sum_s() - row.delay_s) * kMsPerS <= kLegsSumToleranceMs;
}

}  // namespace satsim::routing_app
