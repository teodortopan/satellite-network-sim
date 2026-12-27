#include "plain.hpp"

#include <cmath>
#include <cstddef>
#include <limits>
#include <tuple>
#include <vector>

#include "satsim/network/graph.hpp"
#include "satsim/network/shortest_path.hpp"

namespace satsim::network::testing {

ShortestPaths plain_shortest_paths(const Graph& graph, std::size_t source,
                                   const std::vector<std::size_t>& blocked) {
  const std::size_t n = graph.node_count();
  ShortestPaths r{.source = source,
                  .delay_s = std::vector<double>(n, std::numeric_limits<double>::infinity()),
                  .hops = std::vector<std::size_t>(n, 0),
                  .predecessor = std::vector<std::size_t>(n, kNoNode)};
  // Settled, or never to be entered.
  std::vector<bool> done(n, false);
  for (const std::size_t node : blocked) {
    done[node] = true;
  }
  done[source] = false;
  r.delay_s[source] = 0.0;
  for (std::size_t round = 0; round < n; ++round) {
    std::size_t best = kNoNode;
    for (std::size_t v = 0; v < n; ++v) {
      if (done[v] || std::isinf(r.delay_s[v])) {
        continue;
      }
      // (delay, hops, node) lexicographically; v > best always, so a tie keeps best.
      if (best == kNoNode || r.delay_s[v] < r.delay_s[best] ||
          (r.delay_s[v] == r.delay_s[best] && r.hops[v] < r.hops[best])) {
        best = v;
      }
    }
    if (best == kNoNode) {
      break;
    }
    done[best] = true;
    for (const Edge& e : graph.edges_from(best)) {
      if (done[e.to]) {
        continue;
      }
      const double d = r.delay_s[best] + e.delay_s;
      const std::size_t h = r.hops[best] + 1;
      if (std::tie(d, h, best) < std::tie(r.delay_s[e.to], r.hops[e.to], r.predecessor[e.to])) {
        r.delay_s[e.to] = d;
        r.hops[e.to] = h;
        r.predecessor[e.to] = best;
      }
    }
  }
  return r;
}

Graph reversed(const Graph& graph) {
  Graph result(graph.node_count());
  for (std::size_t from = 0; from < graph.node_count(); ++from) {
    for (const Edge& edge : graph.edges_from(from)) {
      static_cast<void>(result.add_edge(edge.to, from, edge.delay_s));
    }
  }
  return result;
}

}  // namespace satsim::network::testing
