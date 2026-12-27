#include "satsim/network/shortest_path.hpp"

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

#include "dijkstra.hpp"
#include "satsim/network/graph.hpp"

namespace satsim::network {

std::vector<std::size_t> ShortestPaths::path_to(std::size_t node) const {
  if (!reachable(node)) {
    return {};
  }
  std::vector<std::size_t> path;
  path.reserve(hops[node] + 1);
  for (std::size_t n = node; n != kNoNode; n = predecessor[n]) {
    path.push_back(n);
  }
  std::reverse(path.begin(), path.end());
  return path;
}

namespace {

// One entry per node, nonzero for the nodes of `blocked`; empty if `blocked` is.
std::vector<std::uint8_t> mask_of(std::size_t node_count, std::span<const std::size_t> blocked) {
  std::vector<std::uint8_t> mask;
  if (!blocked.empty()) {
    mask.assign(node_count, 0);
  }
  for (const std::size_t node : blocked) {
    if (node < node_count) {
      mask[node] = 1;
    }
  }
  return mask;
}

ShortestPaths search(const Graph& graph, std::size_t source, std::span<const std::size_t> blocked,
                     std::size_t stop_at) {
  return detail::dijkstra(
      graph.node_count(), [&](std::size_t node) { return graph.edges_from(node); }, source,
      mask_of(graph.node_count(), blocked), stop_at);
}

}  // namespace

ShortestPaths shortest_paths(const Graph& graph, std::size_t source) {
  return search(graph, source, {}, kNoNode);
}

ShortestPaths shortest_paths_avoiding(const Graph& graph, std::size_t source,
                                      std::span<const std::size_t> blocked) {
  return search(graph, source, blocked, kNoNode);
}

std::vector<std::size_t> shortest_path(const Graph& graph, std::size_t source, std::size_t target,
                                       std::span<const std::size_t> blocked) {
  return search(graph, source, blocked, target).path_to(target);
}

}  // namespace satsim::network
