#include "satsim/network/paths_to.hpp"

#include <cstddef>
#include <numeric>
#include <span>
#include <utility>
#include <vector>

#include "dijkstra.hpp"
#include "satsim/network/graph.hpp"
#include "satsim/network/shortest_path.hpp"

namespace satsim::network {

std::vector<std::size_t> PathsTo::path_from(std::size_t node) const {
  if (!reachable(node)) {
    return {};
  }
  std::vector<std::size_t> path;
  path.reserve(hops[node] + 1);
  for (std::size_t n = node; n != kNoNode; n = next[n]) {
    path.push_back(n);
  }
  return path;
}

namespace {

// Every edge of a graph turned round, in one block: those leaving a node side by side, in the
// order of the nodes they reach.
class ReversedEdges {
 public:
  explicit ReversedEdges(const Graph& graph)
      : first_(graph.node_count() + 1, 0), edges_(graph.edge_count()) {
    const std::size_t n = graph.node_count();
    for (std::size_t from = 0; from < n; ++from) {
      for (const Edge& edge : graph.edges_from(from)) {
        ++first_[edge.to + 1];
      }
    }
    std::partial_sum(first_.begin(), first_.end(), first_.begin());
    std::vector<std::size_t> next(first_.begin(), first_.end() - 1);
    for (std::size_t from = 0; from < n; ++from) {
      for (const Edge& edge : graph.edges_from(from)) {
        edges_[next[edge.to]++] = Edge{.to = from, .delay_s = edge.delay_s};
      }
    }
  }

  [[nodiscard]] std::span<const Edge> edges_from(std::size_t node) const noexcept {
    return std::span(edges_).subspan(first_[node], first_[node + 1] - first_[node]);
  }

 private:
  // The edges leaving node v are edges_[first_[v]] up to edges_[first_[v + 1]], excluded.
  std::vector<std::size_t> first_;
  std::vector<Edge> edges_;
};

}  // namespace

PathsTo shortest_paths_to(const Graph& graph, std::size_t target) {
  const ReversedEdges reversed(graph);
  ShortestPaths from_target = detail::dijkstra(
      graph.node_count(), [&](std::size_t node) { return reversed.edges_from(node); }, target, {});
  return PathsTo{
      .target = target,
      .delay_s = std::move(from_target.delay_s),
      .hops = std::move(from_target.hops),
      .next = std::move(from_target.predecessor),
  };
}

}  // namespace satsim::network
