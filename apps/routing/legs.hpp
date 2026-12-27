#pragma once

#include <array>
#include <cstddef>
#include <optional>
#include <string>
#include <string_view>

#include "inputs/inputs.hpp"
#include "routing/engine.hpp"
#include "routing/graph.hpp"
#include "satsim/topology/positions.hpp"

// The parts ("legs") of a route: how long each is and how much time it takes (--legs-out).
// Worked out from the step's positions and the ground sites, not from the graph the route was
// found in, so that adding the legs up again checks the route's delay.

namespace satsim::routing_app {

/// The legs CSV columns, in order. One row per ok row of the routes CSV, in the same order;
/// utc, from, to, model and strategy are that row's. Distances are straight lines between
/// positions of the same instant, or great circles on the mean sphere for cables.
///  - up: the sender's dish to the first satellite; lasers: the sum over the laser links (0
///    when there is none); down: the last satellite to the receiving dish (best case) or to
///    the gateway (realistic);
///  - cable_to_exit: the gateway to the sender's home PoP; cable_from_exit: the PoP to the
///    destination (both empty in the best case);
///  - first_height_km, last_height_km: the height of the route's first and last satellite
///    above the WGS-84 ellipsoid;
///  - straight: the great circle between the two places, light over it in a vacuum, and light
///    in a cable over it (the run's fibre factor).
/// The hop delay is inside the times, never the distances: once in up_ms, once per laser link
/// in lasers_ms, once in down_ms. So the _ms columns of the legs add up to one_way_ms.
inline constexpr std::array<std::string_view, 20> kLegsColumns = {"utc",
                                                                  "from",
                                                                  "to",
                                                                  "model",
                                                                  "strategy",
                                                                  "up_km",
                                                                  "up_ms",
                                                                  "lasers_km",
                                                                  "lasers_ms",
                                                                  "down_km",
                                                                  "down_ms",
                                                                  "cable_to_exit_km",
                                                                  "cable_to_exit_ms",
                                                                  "cable_from_exit_km",
                                                                  "cable_from_exit_ms",
                                                                  "first_height_km",
                                                                  "last_height_km",
                                                                  "straight_km",
                                                                  "straight_light_ms",
                                                                  "straight_cable_ms"};

/// The largest difference allowed between the legs' sum and the route's delay, ms: rounding
/// only (1e-9 ms is 0.3 mm of path).
inline constexpr double kLegsSumToleranceMs = 1e-9;

struct Leg {
  double km = 0.0;
  double s = 0.0;
};

struct RouteLegs {
  Leg up;
  Leg lasers;
  Leg down;
  /// Set in the realistic model only.
  std::optional<Leg> cable_to_exit;
  std::optional<Leg> cable_from_exit;
  double first_height_km = 0.0;
  double last_height_km = 0.0;

  [[nodiscard]] double sum_s() const noexcept;
};

/// What the legs of a route are measured with: the run's sites, the hop delay and the fibre
/// factor. `inputs` must outlive it.
class LegMeter {
 public:
  LegMeter(const app::Inputs& inputs, EndpointModel model, double hop_delay_s, double fibre_factor)
      : inputs_(&inputs), model_(model), hop_delay_s_(hop_delay_s), fibre_factor_(fibre_factor) {}

  /// The legs of an ok row, with the satellites where `positions` has them. A route that is not
  /// dish, satellites, end (or, realistic, dish, satellites, gateway, end of a sender with a
  /// home PoP), or a satellite without a position, gives NaN, which never passes the sum check.
  [[nodiscard]] RouteLegs measure(const GraphLayout& layout,
                                  const topology::StepPositions& positions,
                                  const RouteRow& row) const;

  /// One row of the legs CSV with its line end.
  void append_row(std::string& line, std::string_view time_text, std::string_view strategy_name,
                  const RouteRow& row, const RouteLegs& legs) const;

 private:
  const app::Inputs* inputs_;
  EndpointModel model_;
  double hop_delay_s_;
  double fibre_factor_;
};

/// Whether the legs add up to the row's delay within kLegsSumToleranceMs.
[[nodiscard]] bool legs_add_up(const RouteLegs& legs, const RouteRow& row) noexcept;

}  // namespace satsim::routing_app
