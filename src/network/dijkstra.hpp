#pragma once

// Dijkstra's algorithm with the tie rule of satsim/network/shortest_path.hpp, for any storage of
// the edges. Private to the module: shortest_path.cpp runs it on a Graph, paths_to.cpp on a
// graph's edges reversed.

#include <bit>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <span>
#include <vector>

#include "satsim/network/graph.hpp"
#include "satsim/network/shortest_path.hpp"

namespace satsim::network::detail {

// A (delay, hops, node) label waiting in the queue, ordered lexicographically: the order in
// which labels become final.
//
// The three are kept as two whole numbers, because the queue's comparisons are most of a
// search's time and this one compiles to a few instructions without a jump the processor could
// guess wrong (measured on a graph of the network's size: 0.8 ms a search against 1.4 with the
// three compared one after the other):
//  - The bits of a double that is not NaN and not negative (nor -0.0), read as a whole number,
//    order as the doubles do. Every delay here is one: Graph refuses negative and non-finite
//    delays, the source starts at +0.0, and +0.0 or more plus an edge's delay (also -0.0, which
//    Graph accepts) is +0.0 or more.
//  - Hops and node take 32 bits each: Graph has at most 2^32 nodes, and a chosen path has fewer
//    hops than the graph has nodes.
class QueuedLabel {
 public:
  QueuedLabel(double delay_s, std::size_t hops, std::size_t node) noexcept
      : delay_bits_(std::bit_cast<std::uint64_t>(delay_s)),
        hops_and_node_((static_cast<std::uint64_t>(hops) << 32U) |
                       static_cast<std::uint64_t>(node)) {}

  [[nodiscard]] double delay_s() const noexcept { return std::bit_cast<double>(delay_bits_); }
  [[nodiscard]] std::size_t hops() const noexcept {
    return static_cast<std::size_t>(hops_and_node_ >> 32U);
  }
  [[nodiscard]] std::size_t node() const noexcept {
    return static_cast<std::size_t>(hops_and_node_ & 0xFFFFFFFFU);
  }

  // b < a as one 128-bit subtraction does it: the lower halves' borrow is added to a's upper
  // half. It cannot overflow, because the largest delay (+infinity) is far below 2^64 - 1.
  friend bool operator>(const QueuedLabel& a, const QueuedLabel& b) noexcept {
    const auto borrow = static_cast<std::uint64_t>(b.hops_and_node_ < a.hops_and_node_);
    return b.delay_bits_ < a.delay_bits_ + borrow;
  }

 private:
  std::uint64_t delay_bits_;
  std::uint64_t hops_and_node_;
};

// The labels waiting, smallest first: a binary heap. std::priority_queue would do, but whether
// its choice between two children compiles to a jump (guessed wrong half the time) depends on
// the compiler and the code around it: measured with GCC, 1.2 ms a search against 0.8 here,
// where the choice is written as arithmetic.
class LabelQueue {
 public:
  [[nodiscard]] bool empty() const noexcept { return heap_.empty(); }

  void push(const QueuedLabel& label) {
    heap_.push_back(label);
    move_up(heap_.size() - 1, label);
  }

  // Removes and returns the smallest label. Precondition: not empty.
  QueuedLabel pop() {
    const QueuedLabel top = heap_.front();
    const QueuedLabel last = heap_.back();
    heap_.pop_back();
    const std::size_t n = heap_.size();
    if (n == 0) {
      return top;
    }
    // The hole left at the top moves down to a leaf, its smaller child taking its place each
    // time; the last label, usually a large one, then goes into it and moves up if it must.
    std::size_t hole = 0;
    std::size_t child = 1;
    while (child + 1 < n) {
      child += static_cast<std::size_t>(heap_[child] > heap_[child + 1]);
      heap_[hole] = heap_[child];
      hole = child;
      child = 2 * hole + 1;
    }
    if (child < n) {
      heap_[hole] = heap_[child];
      hole = child;
    }
    move_up(hole, last);
    return top;
  }

 private:
  // Puts `label` at `hole`, or as far above it as its parents are larger.
  void move_up(std::size_t hole, const QueuedLabel& label) {
    while (hole > 0) {
      const std::size_t parent = (hole - 1) / 2;
      if (!(heap_[parent] > label)) {
        break;
      }
      heap_[hole] = heap_[parent];
      hole = parent;
    }
    heap_[hole] = label;
  }

  // Never smaller than its parent: heap_[i] >= heap_[(i - 1) / 2].
  std::vector<QueuedLabel> heap_;
};

// The tree of chosen paths from `source`. `edges_from(u)` gives the edges leaving node u;
// `blocked` is empty (no node blocked) or has one entry per node, nonzero for a node that is
// never entered.
//
// With `stop_at` a node, the search ends as soon as that node's label is final. The labels on
// its chosen path are then final too (each was settled before the next), so path_to(stop_at) is
// that of the whole search; every other label may not be, so the tree must not leave the
// module.
template <typename EdgesFrom>
[[nodiscard]] ShortestPaths dijkstra(std::size_t node_count, const EdgesFrom& edges_from,
                                     std::size_t source, std::span<const std::uint8_t> blocked,
                                     std::size_t stop_at = kNoNode) {
  const bool any_blocked = !blocked.empty();
  ShortestPaths result{
      .source = source,
      .delay_s = std::vector<double>(node_count, std::numeric_limits<double>::infinity()),
      .hops = std::vector<std::size_t>(node_count, 0),
      .predecessor = std::vector<std::size_t>(node_count, kNoNode),
  };
  std::vector<std::uint8_t> settled(node_count, 0);
  result.delay_s[source] = 0.0;

  LabelQueue queue;
  queue.push(QueuedLabel(0.0, 0, source));
  while (!queue.empty()) {
    const QueuedLabel top = queue.pop();
    const std::size_t u = top.node();
    if (settled[u] != 0) {
      continue;  // A stale entry: u was settled with a better label.
    }
    settled[u] = 1;
    if (u == stop_at) {
      break;
    }
    const double delay_s = top.delay_s();
    const std::size_t candidate_hops = top.hops() + 1;
    for (const Edge& edge : edges_from(u)) {
      const std::size_t v = edge.to;
      if (settled[v] != 0 || (any_blocked && blocked[v] != 0)) {
        continue;
      }
      // The source is settled first and never relabelled, so v != source here.
      // (delay, hops, predecessor) compared lexicographically, written out: this is the inner
      // loop, and unoptimised sanitizer builds pay for every helper call.
      const double candidate_s = delay_s + edge.delay_s;
      const double current_s = result.delay_s[v];
      if (candidate_s > current_s) {
        continue;
      }
      const std::size_t current_hops = result.hops[v];
      if (candidate_s < current_s || candidate_hops < current_hops) {
        result.delay_s[v] = candidate_s;
        result.hops[v] = candidate_hops;
        result.predecessor[v] = u;
        queue.push(QueuedLabel(candidate_s, candidate_hops, v));
      } else if (candidate_hops == current_hops && u < result.predecessor[v]) {
        result.predecessor[v] = u;  // The queue already holds v with this delay and hops.
      }
    }
  }
  return result;
}

}  // namespace satsim::network::detail
