#pragma once

#include <cstddef>
#include <vector>

#include "satsim/network/graph.hpp"
#include "satsim/network/shortest_path.hpp"

namespace satsim::network::testing {

/// shortest_paths_avoiding as plainly as it can be written, to compare the searches with: an
/// O(n^2) Dijkstra with no queue and no packed keys. Settle the unsettled node with the smallest
/// (delay, hops, node), relax with (delay, hops, predecessor), both compared lexicographically.
/// Every index of `blocked` is below the graph's node count.
[[nodiscard]] ShortestPaths plain_shortest_paths(const Graph& graph, std::size_t source,
                                                 const std::vector<std::size_t>& blocked = {});

/// The same graph with every edge turned round.
[[nodiscard]] Graph reversed(const Graph& graph);

}  // namespace satsim::network::testing
