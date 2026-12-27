// Every tree of every search, compared with the plain version (plain.hpp) on random networks
// built to be full of ties: the searches' packed keys, their queue and their early stop must
// leave no trace in any result.

#include <gtest/gtest.h>

#include <algorithm>
#include <array>
#include <cstddef>
#include <random>
#include <utility>
#include <vector>

#include "plain.hpp"
#include "satsim/network/graph.hpp"
#include "satsim/network/paths_to.hpp"
#include "satsim/network/shortest_path.hpp"

namespace {

using satsim::network::Graph;
using satsim::network::PathsTo;
using satsim::network::shortest_path;
using satsim::network::shortest_paths;
using satsim::network::shortest_paths_avoiding;
using satsim::network::shortest_paths_to;
using satsim::network::ShortestPaths;
using satsim::network::testing::plain_shortest_paths;
using satsim::network::testing::reversed;

constexpr std::size_t kNodes = 42;

struct Case {
  const char* name;
  /// The delays edges are given, each as likely; with one value every path of as many hops
  /// ties. Binary fractions, so that sums are exact and ties are real.
  std::vector<double> delays_s;
  std::size_t edges;
};

// Few enough edges in some to leave nodes unreachable.
const std::vector<Case>& cases() {
  static const std::vector<Case> kCases = {
      {.name = "one delay", .delays_s = {0.25}, .edges = 90},
      {.name = "zero only", .delays_s = {0.0, -0.0}, .edges = 90},
      {.name = "zeros and ties", .delays_s = {0.0, 0.0, 0.25, 0.5, 0.75}, .edges = 120},
      {.name = "sparse", .delays_s = {0.0, 0.25, 0.5}, .edges = 30},
      {.name = "far apart", .delays_s = {0x1p-1074, 0x1p-40, 1.0, 0x1p40}, .edges = 100},
      // Two of the largest overflow to infinity: such a path does not count as one.
      {.name = "overflow", .delays_s = {0x1.8p1023, 1.0, 0.0}, .edges = 60},
      {.name = "no ties", .delays_s = {}, .edges = 110},
  };
  return kCases;
}

Graph random_graph(const Case& c, std::mt19937_64& random) {
  std::uniform_int_distribution<std::size_t> node(0, kNodes - 1);
  std::uniform_real_distribution<double> real(0.0, 0.05);
  Graph g(kNodes);
  for (std::size_t e = 0; e < c.edges; ++e) {
    const double delay_s = c.delays_s.empty()
                               ? real(random)
                               : c.delays_s[std::uniform_int_distribution<std::size_t>(
                                     0, c.delays_s.size() - 1)(random)];
    // Self-loops and parallel edges come up too. Every fifth edge goes one way only.
    const auto refused = e % 5 == 0 ? g.add_edge(node(random), node(random), delay_s)
                                    : g.add_undirected_edge(node(random), node(random), delay_s);
    EXPECT_FALSE(refused.has_value());
  }
  return g;
}

bool same_tree(const ShortestPaths& a, const ShortestPaths& b) {
  return a.source == b.source && a.delay_s == b.delay_s && a.hops == b.hops &&
         a.predecessor == b.predecessor;
}

// Counted and asserted once per graph: GCC's ASan makes thousands of assertions slow.
TEST(EveryTreeTest, EverySearchEqualsThePlainVersionOnRandomNetworks) {
  std::mt19937_64 random(20261227);
  std::uniform_int_distribution<std::size_t> node(0, kNodes - 1);
  std::size_t unreachable = 0;
  for (const Case& c : cases()) {
    std::size_t tied = 0;
    for (int i = 0; i < 4; ++i) {
      const Graph g = random_graph(c, random);
      const Graph turned = reversed(g);
      std::size_t wrong_trees = 0;
      std::size_t wrong_avoiding = 0;
      std::size_t wrong_to = 0;
      std::size_t wrong_paths = 0;
      for (std::size_t source = 0; source < kNodes; source += 5) {
        const ShortestPaths plain = plain_shortest_paths(g, source);
        wrong_trees += same_tree(shortest_paths(g, source), plain) ? 0U : 1U;

        std::vector<std::size_t> blocked;
        blocked.reserve(6);
        for (int b = 0; b < 6; ++b) {
          blocked.push_back(node(random));  // Now and then the source itself, or one twice.
        }
        const ShortestPaths plain_avoiding = plain_shortest_paths(g, source, blocked);
        wrong_avoiding +=
            same_tree(shortest_paths_avoiding(g, source, blocked), plain_avoiding) ? 0U : 1U;

        const PathsTo to = shortest_paths_to(g, source);
        const ShortestPaths plain_to = plain_shortest_paths(turned, source);
        wrong_to += to.target == source && to.delay_s == plain_to.delay_s &&
                            to.hops == plain_to.hops && to.next == plain_to.predecessor
                        ? 0U
                        : 1U;

        for (std::size_t target = 0; target < kNodes; ++target) {
          wrong_paths += shortest_path(g, source, target) == plain.path_to(target) ? 0U : 1U;
          wrong_paths +=
              shortest_path(g, source, target, blocked) == plain_avoiding.path_to(target) ? 0U : 1U;
          unreachable += plain.reachable(target) ? 0U : 1U;
          const auto as_far =
              std::count(plain.delay_s.begin(), plain.delay_s.end(), plain.delay_s[target]);
          tied += plain.reachable(target) && as_far > 1 ? 1U : 0U;
        }
      }
      ASSERT_EQ(wrong_trees, 0U) << c.name << ", graph " << i;
      ASSERT_EQ(wrong_avoiding, 0U) << c.name << ", graph " << i;
      ASSERT_EQ(wrong_to, 0U) << c.name << ", graph " << i;
      ASSERT_EQ(wrong_paths, 0U) << c.name << ", graph " << i;
    }
    EXPECT_EQ(tied > 0, !c.delays_s.empty()) << c.name;  // The cases are what they claim to be.
  }
  EXPECT_GT(unreachable, 0U);
}

// A 6 x 7 torus with every delay equal: between most pairs of nodes there are many paths of the
// same delay and hops, so nearly every predecessor is chosen by the last rule, the lowest index.
// The edges are added in shuffled order.
TEST(EveryTreeTest, TorusOfEqualLinks) {
  std::vector<std::pair<std::size_t, std::size_t>> links;
  for (std::size_t plane = 0; plane < 6; ++plane) {
    for (std::size_t slot = 0; slot < 7; ++slot) {
      links.emplace_back((plane * 7) + slot, (plane * 7) + ((slot + 1) % 7));
      links.emplace_back((plane * 7) + slot, (((plane + 1) % 6) * 7) + slot);
    }
  }
  std::mt19937_64 random(7);
  for (const double delay_s : {0.0, 0.0078125}) {
    std::shuffle(links.begin(), links.end(), random);
    Graph g(kNodes);
    for (const auto& [a, b] : links) {
      ASSERT_FALSE(g.add_undirected_edge(a, b, delay_s).has_value());
    }
    for (std::size_t source = 0; source < kNodes; ++source) {
      const ShortestPaths plain = plain_shortest_paths(g, source);
      ASSERT_TRUE(same_tree(shortest_paths(g, source), plain)) << "source " << source;
      const PathsTo to = shortest_paths_to(g, source);
      ASSERT_EQ(to.next, plain.predecessor) << "target " << source;
    }
  }
}

// A graph of 2 chains, one of many short links and one of few long ones, that meet with the
// same delay: the fewer hops win although the longer chain's indices are lower.
TEST(EveryTreeTest, HopsDecideBeforeIndices) {
  Graph g(12);
  for (std::size_t i = 0; i < 8; ++i) {
    ASSERT_FALSE(g.add_undirected_edge(i, i + 1, 0.125).has_value());  // 0-1-...-8: 1 s, 8 hops.
  }
  ASSERT_FALSE(g.add_undirected_edge(0, 9, 0.5).has_value());  // 0-9-8: 1 s, 2 hops.
  ASSERT_FALSE(g.add_undirected_edge(9, 8, 0.5).has_value());
  const std::vector<std::size_t> expected{0, 9, 8};
  EXPECT_EQ(shortest_paths(g, 0).path_to(8), expected);
  EXPECT_EQ(shortest_path(g, 0, 8), expected);
  EXPECT_EQ(shortest_paths_to(g, 0).path_from(8), (std::vector<std::size_t>{8, 9, 0}));
  EXPECT_EQ(shortest_path(g, 0, 0), (std::vector<std::size_t>{0}));
  EXPECT_TRUE(shortest_path(g, 0, 11).empty());
  EXPECT_TRUE(shortest_path(g, 0, 8, std::array<std::size_t, 1>{8}).empty());
}

}  // namespace
