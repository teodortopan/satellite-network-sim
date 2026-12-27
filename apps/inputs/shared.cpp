#include "inputs/shared.hpp"

#include <algorithm>
#include <cstddef>
#include <iterator>
#include <memory>
#include <optional>
#include <span>
#include <tuple>
#include <utility>
#include <vector>

#include "satsim/constellation/classification.hpp"
#include "satsim/constellation/geometry.hpp"
#include "satsim/ground/sites.hpp"
#include "satsim/orbit/propagator.hpp"
#include "satsim/parallel/pool.hpp"
#include "satsim/time/earth_orientation.hpp"
#include "satsim/time/utc_time.hpp"
#include "satsim/topology/geometry.hpp"
#include "satsim/topology/ground_links.hpp"
#include "satsim/topology/positions.hpp"

namespace satsim::app {

namespace {

// The members of each struct a key is made of. A structured binding names every member, so
// adding one to the struct stops the compile here until the key has it too.

auto members(const constellation::ShellDefinition& s) {
  const auto& [name, inclination, tolerance, min_height, max_height, gap, min_plane_size] = s;
  return std::tie(name, inclination, tolerance, min_height, max_height, gap, min_plane_size);
}

auto members(const constellation::ExcludedGroup& g) {
  const auto& [name, reason, min_inclination, max_inclination, min_height, max_height] = g;
  return std::tie(name, reason, min_inclination, max_inclination, min_height, max_height);
}

auto members(const constellation::GeometrySampling& s) {
  const auto& [samples_per_orbit, drift_baseline_s] = s;
  return std::tie(samples_per_orbit, drift_baseline_s);
}

auto members(const topology::ElevationMaskSettings& m) {
  const auto& [allowance, limit, mask, min_elevation, max_range] = m;
  return std::tie(allowance, limit, mask, min_elevation, max_range);
}

template <typename T>
bool same_members(const T& a, const T& b) {
  return members(a) == members(b);
}

bool same_config(const constellation::ClassificationConfig& a,
                 const constellation::ClassificationConfig& b) {
  const auto& [shells_a, groups_a, launch_a, sampling_a] = a;
  const auto& [shells_b, groups_b, launch_b, sampling_b] = b;
  return std::ranges::equal(shells_a, shells_b, same_members<constellation::ShellDefinition>) &&
         std::ranges::equal(groups_a, groups_b, same_members<constellation::ExcludedGroup>) &&
         launch_a == launch_b && same_members(sampling_a, sampling_b);
}

// The place alone: a site's name decides nothing about what it sees.
bool same_place(const ground::GroundSite& a, const ground::GroundSite& b) {
  const auto& [name_a, latitude_a, longitude_a, position_a] = a;
  const auto& [name_b, latitude_b, longitude_b, position_b] = b;
  return latitude_a == latitude_b && longitude_a == longitude_b && position_a == position_b;
}

}  // namespace

bool operator==(const NetworkKey& a, const NetworkKey& b) {
  const auto& [snapshot_a, reference_a, config_a, shells_a] = a;
  const auto& [snapshot_b, reference_b, config_b, shells_b] = b;
  return snapshot_a == snapshot_b && reference_a == reference_b && shells_a == shells_b &&
         same_config(config_a, config_b);
}

SharedSteps::SharedSteps(std::vector<std::optional<orbit::Propagator>> propagators,
                         constellation::Classification working,
                         time::EarthOrientationTable earth_orientation, std::size_t max_instants)
    : propagators_(std::move(propagators)),
      working_(std::move(working)),
      earth_orientation_(std::move(earth_orientation)),
      max_instants_(std::max(max_instants, std::size_t{1})) {}

std::size_t SharedSteps::site_list(std::span<const ground::GroundSite> sites,
                                   const topology::ElevationMaskSettings& mask) {
  const auto known = std::ranges::find_if(site_lists_, [&](const SiteList& list) {
    return same_members(list.mask, mask) && std::ranges::equal(list.sites, sites, same_place);
  });
  if (known != site_lists_.end()) {
    return static_cast<std::size_t>(std::distance(site_lists_.begin(), known));
  }
  site_lists_.push_back(SiteList{.sites = {sites.begin(), sites.end()},
                                 .mask = mask,
                                 .visibility = topology::GroundVisibility(sites, working_, mask)});
  return site_lists_.size() - 1;
}

SharedSteps::Instant* SharedSteps::instant(const time::UtcTime& utc, parallel::Pool* pool) {
  auto it = instants_.find(utc);
  if (it == instants_.end()) {
    const std::optional<time::EarthOrientation> eop = earth_orientation_.at(utc);
    if (!eop) {
      return nullptr;
    }
    auto positions = std::make_shared<const topology::StepPositions>(
        topology::positions_at(propagators_, utc, *eop, pool));
    if (instants_.size() >= max_instants_) {
      instants_.erase(std::ranges::min_element(
          instants_, {}, [](const auto& entry) { return entry.second.last_used; }));
    }
    it = instants_.emplace(utc, Instant{.positions = std::move(positions), .visible = {}}).first;
  }
  it->second.last_used = ++uses_;
  return &it->second;
}

std::shared_ptr<const topology::StepPositions> SharedSteps::positions(const time::UtcTime& utc,
                                                                      parallel::Pool* pool) {
  const Instant* found = instant(utc, pool);
  return found == nullptr ? nullptr : found->positions;
}

std::shared_ptr<const SharedSteps::Visible> SharedSteps::visible(const time::UtcTime& utc,
                                                                 std::size_t site_list,
                                                                 parallel::Pool* pool) {
  Instant* found = instant(utc, pool);
  if (found == nullptr) {
    return nullptr;
  }
  std::shared_ptr<const Visible>& kept = found->visible[site_list];
  if (!kept) {
    Visible visible = site_lists_.at(site_list).visibility.at(*found->positions, pool);
    for (std::vector<topology::VisibleSatellite>& seen : visible) {
      seen.shrink_to_fit();  // Kept for long: without the room the lists grew into.
    }
    kept = std::make_shared<const Visible>(std::move(visible));
  }
  return kept;
}

}  // namespace satsim::app
