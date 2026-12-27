#pragma once

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <iterator>
#include <map>
#include <memory>
#include <optional>
#include <span>
#include <string>
#include <utility>
#include <vector>

#include "inputs/inputs.hpp"
#include "satsim/constellation/classification.hpp"
#include "satsim/ground/home_pop.hpp"
#include "satsim/ground/sites.hpp"
#include "satsim/orbit/element_set.hpp"
#include "satsim/orbit/propagator.hpp"
#include "satsim/orbit/snapshot.hpp"
#include "satsim/parallel/pool.hpp"
#include "satsim/time/earth_orientation.hpp"
#include "satsim/time/utc_time.hpp"
#include "satsim/topology/geometry.hpp"
#include "satsim/topology/ground_links.hpp"
#include "satsim/topology/link_plan.hpp"
#include "satsim/topology/positions.hpp"

// What several runs in one process share (the failures program's --batch): the loaded files,
// the shells and planes, the laser plan, and the satellite positions and ground links of each
// instant. Every value is kept under exactly the inputs that decide it, compared by value, so
// runs that differ in one of them get values of their own. Nothing here depends on a failure,
// a routing setting or a link's state.
//
// A file is read once per path: a file changed while the runs go on is not read again.
// Used by one thread at a time (a value may be worked out with a parallel::Pool).

namespace satsim::app {

/// Values by key, compared one by one: at most kMaxEntries, the one used longest ago dropped
/// for a new one (whoever still holds it keeps it).
template <typename Key, typename Value, std::size_t kMaxEntries = 8>
class KeyedStore {
 public:
  /// The value kept under `key`, now the most recently used, or nullptr.
  [[nodiscard]] std::shared_ptr<Value> find(const Key& key) {
    const auto hit = std::find_if(entries_.begin(), entries_.end(),
                                  [&](const auto& entry) { return entry.first == key; });
    if (hit == entries_.end()) {
      return nullptr;
    }
    std::rotate(hit, std::next(hit), entries_.end());
    return entries_.back().second;
  }
  std::shared_ptr<Value> add(Key key, Value value) {
    if (entries_.size() >= kMaxEntries) {
      entries_.erase(entries_.begin());
    }
    entries_.emplace_back(std::move(key), std::make_shared<Value>(std::move(value)));
    return entries_.back().second;
  }
  [[nodiscard]] std::size_t size() const noexcept { return entries_.size(); }

 private:
  /// Most recently used last.
  std::vector<std::pair<Key, std::shared_ptr<Value>>> entries_;
};

/// Satellite positions and ground links per instant, for one set of propagators. The positions
/// are kept by UTC instant; the ground links by instant and site list with its mask.
class SharedSteps {
 public:
  using Visible = std::vector<std::vector<topology::VisibleSatellite>>;

  /// Instants kept before the one used longest ago is dropped: one of Phase 4's windows (at most
  /// 390 instants with the look-ahead), at 1.2 MB an instant with its 241 gateways' links. Runs
  /// over the same window should follow one another.
  static constexpr std::size_t kMaxInstants = 400;

  /// `propagators` has one entry per satellite of `working` (topology::positions_at,
  /// GroundVisibility); `earth_orientation` belongs to the same snapshot.
  SharedSteps(std::vector<std::optional<orbit::Propagator>> propagators,
              constellation::Classification working, time::EarthOrientationTable earth_orientation,
              std::size_t max_instants = kMaxInstants);

  /// The number of a site list under a mask, for visible(): the same number exactly when every
  /// site's place, their order and every mask setting are the same.
  [[nodiscard]] std::size_t site_list(std::span<const ground::GroundSite> sites,
                                      const topology::ElevationMaskSettings& mask);

  /// topology::positions_at(propagators, utc, the table's values at utc); nullptr when the
  /// table has none.
  [[nodiscard]] std::shared_ptr<const topology::StepPositions> positions(
      const time::UtcTime& utc, parallel::Pool* pool = nullptr);

  /// GroundVisibility::at of a site list at an instant; nullptr when the table has no values.
  [[nodiscard]] std::shared_ptr<const Visible> visible(const time::UtcTime& utc,
                                                       std::size_t site_list,
                                                       parallel::Pool* pool = nullptr);

  [[nodiscard]] std::size_t instants_kept() const noexcept { return instants_.size(); }

 private:
  struct SiteList {
    std::vector<ground::GroundSite> sites;
    topology::ElevationMaskSettings mask;
    topology::GroundVisibility visibility;
  };
  struct Instant {
    std::shared_ptr<const topology::StepPositions> positions;
    std::map<std::size_t, std::shared_ptr<const Visible>> visible;  // By site list.
    std::uint64_t last_used = 0;
  };

  /// The kept instant, worked out if need be; nullptr without Earth-orientation values.
  Instant* instant(const time::UtcTime& utc, parallel::Pool* pool);

  std::vector<std::optional<orbit::Propagator>> propagators_;
  constellation::Classification working_;
  time::EarthOrientationTable earth_orientation_;
  std::size_t max_instants_;
  std::vector<SiteList> site_lists_;
  std::map<time::UtcTime, Instant> instants_;
  std::uint64_t uses_ = 0;
};

/// The element sets of one snapshot directory, one per satellite.
struct SharedElements {
  orbit::ElementFileLoad standard_file;
  orbit::ElementFileLoad supplemental_file;
  std::size_t superseded = 0;
  std::vector<orbit::ElementSet> sets;
};

/// Everything the shells, planes and propagators of a run depend on.
struct NetworkKey {
  std::filesystem::path snapshot_dir;
  /// The reference time (the plan time, or the start).
  time::UtcTime reference;
  constellation::ClassificationConfig config;
  /// The shells used; empty means every one.
  std::vector<std::string> shells;

  friend bool operator==(const NetworkKey& a, const NetworkKey& b);
};

/// What a planned laser list depends on besides the network.
struct PlanKey {
  topology::LaserPattern pattern = topology::LaserPattern::kThree;
  double atmosphere_km = 0.0;

  friend bool operator==(const PlanKey&, const PlanKey&) = default;
};

/// The shells and planes at a reference time, and what follows from them alone. The members are
/// Inputs' of the same names.
struct SharedNetwork {
  constellation::Classification classification;
  std::vector<bool> shell_used;
  constellation::Classification working;
  std::vector<std::optional<orbit::Propagator>> propagators;
  /// Every plane member at the reference time.
  topology::StepPositions at_reference;
  KeyedStore<PlanKey, topology::LinkPlan> plans;
  /// Made when the first run asks for it.
  std::shared_ptr<SharedSteps> steps;
};

/// One ground-data directory: everything but the cities file.
struct SharedGround {
  std::vector<GatewaySite> gateways;
  /// pairs_in_file is not set here: it belongs to the cities file.
  GroundCounts counts;
  ground::HomePopFinder finder;
};

/// Every value kept for the runs of a process. prepare_inputs fills it and reads it.
struct SharedInputs {
  KeyedStore<std::filesystem::path, time::EarthOrientationTable> earth_orientation;
  KeyedStore<std::filesystem::path, SharedElements> elements;
  KeyedStore<std::filesystem::path, SharedGround> ground;
  /// Few, because each may keep SharedSteps::kMaxInstants instants.
  KeyedStore<NetworkKey, SharedNetwork, 2> networks;
};

}  // namespace satsim::app
