#include "failures/geometry.hpp"

#include <Eigen/Core>
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <iterator>
#include <memory>
#include <optional>
#include <span>
#include <string>
#include <utility>
#include <vector>

#include "common/csv.hpp"
#include "common/steps.hpp"
#include "inputs/inputs.hpp"
#include "inputs/shared.hpp"
#include "satsim/frames/sun.hpp"
#include "satsim/ground/sites.hpp"
#include "satsim/orbit/propagator.hpp"
#include "satsim/parallel/pool.hpp"
#include "satsim/time/earth_orientation.hpp"
#include "satsim/time/utc_time.hpp"
#include "satsim/topology/ground_links.hpp"
#include "satsim/topology/link_state.hpp"
#include "satsim/topology/positions.hpp"

namespace satsim::failures_app {

namespace {

// Every city, then every gateway: app::StepSource's sites.
std::vector<ground::GroundSite> sites_of(const app::Inputs& inputs) {
  std::vector<ground::GroundSite> sites;
  sites.reserve(inputs.cities.size() + inputs.gateways.size());
  for (const ground::City& city : inputs.cities) {
    sites.push_back(city.site);
  }
  for (const app::GatewaySite& gateway : inputs.gateways) {
    sites.push_back(gateway.site);
  }
  return sites;
}

const std::optional<Eigen::Vector3d>& position_of(const StepGeometry& step, std::size_t satellite) {
  static const std::optional<Eigen::Vector3d> kNone;
  return satellite < step.position_ecef_km.size() ? step.position_ecef_km[satellite] : kNone;
}

}  // namespace

SnapshotGeometry::SnapshotGeometry(const app::Inputs& inputs, const app::InputOptions& options,
                                   parallel::Pool* pool, std::size_t cache_steps)
    : inputs_(&inputs),
      start_(options.start),
      step_ns_(options.step_ns),
      limits_(options.limits),
      sites_(sites_of(inputs)),
      city_count_(inputs.cities.size()),
      visibility_(sites_, inputs.working, options.mask),
      cache_steps_(std::max(cache_steps, std::size_t{1})),
      pool_(pool) {
  if (inputs.shared_steps) {
    const std::span<const ground::GroundSite> all = sites_;
    shared_site_lists_ = {inputs.shared_steps->site_list(all.first(city_count_), options.mask),
                          inputs.shared_steps->site_list(all.subspan(city_count_), options.mask)};
  }
}

const SnapshotGeometry::Cached* SnapshotGeometry::find(std::int64_t step) {
  const auto hit = std::find_if(cache_.begin(), cache_.end(),
                                [&](const std::unique_ptr<Cached>& c) { return c->step == step; });
  if (hit == cache_.end()) {
    return nullptr;
  }
  std::rotate(hit, std::next(hit), cache_.end());
  return cache_.back().get();
}

const SnapshotGeometry::Cached& SnapshotGeometry::cached(std::int64_t step) {
  if (const Cached* hit = find(step)) {
    return *hit;
  }
  const time::UtcTime utc = app::time_of_step(start_, step_ns_, step);
  auto entry = std::make_unique<Cached>(
      Cached{.step = step,
             .geometry =
                 StepGeometry{
                     .utc = utc, .position_ecef_km = {}, .city_visible = {}, .gateway_visible = {}},
             .sun_direction_ecef = std::nullopt});
  const std::optional<time::EarthOrientation> eop = inputs_->earth_orientation.at(utc);
  if (!eop) {
    if (!error_) {
      error_ =
          "no Earth-orientation values for " + app::format_utc_iso(utc, inputs_->fraction_digits);
    }
    entry->geometry.position_ecef_km.assign(inputs_->propagators.size(), std::nullopt);
    entry->geometry.city_visible.assign(city_count_, {});
    entry->geometry.gateway_visible.assign(sites_.size() - city_count_, {});
  } else if (app::SharedSteps* shared = inputs_->shared_steps.get()) {
    // The table covers this instant, so none of the three is null.
    if (const auto positions = shared->positions(utc, pool_)) {
      entry->geometry.position_ecef_km = positions->position_ecef_km;
    }
    if (const auto cities = shared->visible(utc, shared_site_lists_[0], pool_)) {
      entry->geometry.city_visible = *cities;
    }
    if (const auto gateways = shared->visible(utc, shared_site_lists_[1], pool_)) {
      entry->geometry.gateway_visible = *gateways;
    }
  } else {
    topology::StepPositions positions =
        topology::positions_at(inputs_->propagators, utc, *eop, pool_);
    std::vector<std::vector<topology::VisibleSatellite>> visible = visibility_.at(positions, pool_);
    const auto split = visible.begin() + static_cast<std::ptrdiff_t>(city_count_);
    entry->geometry.city_visible.assign(std::make_move_iterator(visible.begin()),
                                        std::make_move_iterator(split));
    entry->geometry.gateway_visible.assign(std::make_move_iterator(split),
                                           std::make_move_iterator(visible.end()));
    entry->geometry.position_ecef_km = std::move(positions.position_ecef_km);
  }
  if (eop && limits_.sun_exclusion_rad) {
    entry->sun_direction_ecef = frames::sun_direction_ecef(utc, *eop);
  }
  if (cache_.size() >= cache_steps_) {
    cache_.erase(cache_.begin());
  }
  cache_.push_back(std::move(entry));
  return *cache_.back();
}

const StepGeometry& SnapshotGeometry::at(std::int64_t step) { return cached(step).geometry; }

topology::LinkState SnapshotGeometry::link_state(std::int64_t step, std::size_t a, std::size_t b) {
  if (find(step) == nullptr) {
    const time::UtcTime utc = app::time_of_step(start_, step_ns_, step);
    if (const std::optional<time::EarthOrientation> eop = inputs_->earth_orientation.at(utc)) {
      return link_state_alone(utc, *eop, a, b);
    }
    // Without Earth-orientation values the step below has no positions, and sets error().
  }
  const Cached& c = cached(step);
  return topology::geometric_link_state(position_of(c.geometry, a), position_of(c.geometry, b),
                                        c.sun_direction_ecef, limits_);
}

topology::LinkState SnapshotGeometry::link_state_alone(
    const time::UtcTime& utc, const time::EarthOrientation& earth_orientation, std::size_t a,
    std::size_t b) const {
  const std::vector<std::optional<orbit::Propagator>>& all = inputs_->propagators;
  const auto propagator_of = [&](std::size_t satellite) {
    return satellite < all.size() ? all[satellite] : std::nullopt;
  };
  const std::array<std::optional<orbit::Propagator>, 2> ends = {propagator_of(a), propagator_of(b)};
  const topology::StepPositions positions = topology::positions_at(ends, utc, earth_orientation);
  std::optional<Eigen::Vector3d> sun_direction_ecef;
  if (limits_.sun_exclusion_rad) {
    sun_direction_ecef = frames::sun_direction_ecef(utc, earth_orientation);
  }
  return topology::geometric_link_state(positions.position_ecef_km[0],
                                        positions.position_ecef_km[1], sun_direction_ecef, limits_);
}

}  // namespace satsim::failures_app
