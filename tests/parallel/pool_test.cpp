// The thread pool: every index exactly once whatever the thread count, the count and the range
// size; empty loops; the caller alone where one range is enough; ranges really running side by
// side; an exception reaching the caller and leaving the pool usable; one loop at a time.
//
// The elements a body writes are plain, not atomic, so that ThreadSanitizer reports two ranges
// that overlap, or a caller that reads before the ranges are done.

#include "satsim/parallel/pool.hpp"

#include <gtest/gtest.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstddef>
#include <limits>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace {

using satsim::parallel::for_ranges;
using satsim::parallel::Pool;

class PoolTest : public ::testing::TestWithParam<std::size_t> {};

INSTANTIATE_TEST_SUITE_P(Threads, PoolTest, ::testing::Values(1, 2, 4, 7),
                         [](const auto& param_info) { return std::to_string(param_info.param); });

TEST_P(PoolTest, EveryIndexExactlyOnceInRangesOfAtMostTheGrain) {
  Pool pool(GetParam());
  EXPECT_EQ(pool.thread_count(), GetParam());
  for (const std::size_t count : {0U, 1U, 2U, 3U, 6U, 7U, 8U, 63U, 64U, 65U, 1000U}) {
    for (const std::size_t grain : {0U, 1U, 3U, 64U, 5000U}) {
      std::vector<int> times(count, 0);
      std::atomic<std::size_t> wrong_ranges{0};
      const std::size_t largest = GetParam() == 1 ? count : std::max<std::size_t>(grain, 1);
      pool.for_ranges(count, grain, [&](std::size_t begin, std::size_t end) {
        if (begin >= end || end > count || end - begin > largest) {
          ++wrong_ranges;
          return;
        }
        for (std::size_t i = begin; i < end; ++i) {
          ++times[i];
        }
      });
      EXPECT_EQ(times, std::vector<int>(count, 1)) << count << " in ranges of " << grain;
      EXPECT_EQ(wrong_ranges, 0U) << count << " in ranges of " << grain;
    }
  }
}

// Many short loops one after another: a thread that wakes late for one loop finds the next.
TEST_P(PoolTest, ManyLoopsOneAfterAnother) {
  Pool pool(GetParam());
  std::vector<std::size_t> sums(5, 0);
  constexpr std::size_t kLoops = 3000;
  for (std::size_t loop = 0; loop < kLoops; ++loop) {
    pool.for_ranges(sums.size(), 1, [&](std::size_t begin, std::size_t end) {
      for (std::size_t i = begin; i < end; ++i) {
        sums[i] += loop + i;
      }
    });
  }
  for (std::size_t i = 0; i < sums.size(); ++i) {
    EXPECT_EQ(sums[i], kLoops * (kLoops - 1) / 2 + kLoops * i);
  }
}

TEST_P(PoolTest, AnEmptyLoopNeverCallsTheBody) {
  Pool pool(GetParam());
  pool.for_ranges(0, 1, [](std::size_t, std::size_t) { throw std::runtime_error("called"); });
}

TEST_P(PoolTest, WhatOneRangeCoversTheCallerDoesItself) {
  Pool pool(GetParam());
  const std::thread::id caller = std::this_thread::get_id();
  std::size_t calls = 0;
  pool.for_ranges(10, 10, [&](std::size_t begin, std::size_t end) {
    EXPECT_EQ(std::this_thread::get_id(), caller);
    EXPECT_EQ(begin, 0U);
    EXPECT_EQ(end, 10U);
    ++calls;
  });
  EXPECT_EQ(calls, 1U);
}

// As many ranges as threads, each waiting until all have started: they do only if every
// thread, the caller included, takes one.
TEST_P(PoolTest, EveryThreadTakesPart) {
  const std::size_t threads = GetParam();
  Pool pool(threads);
  std::atomic<std::size_t> started{0};
  std::atomic<std::size_t> met{0};
  pool.for_ranges(threads, 1, [&](std::size_t begin, std::size_t end) {
    started += end - begin;
    const auto give_up = std::chrono::steady_clock::now() + std::chrono::seconds(30);
    while (started < threads && std::chrono::steady_clock::now() < give_up) {
      std::this_thread::yield();
    }
    met += started == threads ? end - begin : 0;
  });
  EXPECT_EQ(met, threads);
}

TEST_P(PoolTest, AnExceptionReachesTheCallerAndThePoolStaysUsable) {
  Pool pool(GetParam());
  for (const std::size_t bad : {0U, 13U, 99U}) {
    std::string caught;
    try {
      pool.for_ranges(100, 1, [&](std::size_t begin, std::size_t end) {
        if (begin <= bad && bad < end) {
          throw std::runtime_error("index " + std::to_string(bad));
        }
      });
    } catch (const std::runtime_error& e) {
      caught = e.what();
    }
    EXPECT_EQ(caught, "index " + std::to_string(bad));
    // The next loop is whole, and the exception is not thrown again.
    std::vector<int> times(100, 0);
    pool.for_ranges(times.size(), 3, [&](std::size_t begin, std::size_t end) {
      for (std::size_t i = begin; i < end; ++i) {
        ++times[i];
      }
    });
    EXPECT_EQ(times, std::vector<int>(100, 1));
  }
}

// Every range throws: one exception comes out, and most ranges are never started (each thread
// can have taken one before it learns of the first exception, and hardly more).
TEST_P(PoolTest, AfterAnExceptionNoFurtherRangeStarts) {
  Pool pool(GetParam());
  std::atomic<std::size_t> started{0};
  EXPECT_THROW(pool.for_ranges(1'000'000, 1,
                               [&](std::size_t, std::size_t) {
                                 ++started;
                                 throw std::runtime_error("each");
                               }),
               std::runtime_error);
  EXPECT_GE(started, 1U);
  EXPECT_LE(started, GetParam());
}

TEST(PoolRulesTest, NoThreadsAskedForIsTheCallerAlone) { EXPECT_EQ(Pool(0).thread_count(), 1U); }

// A loop inside a loop would wait for itself forever.
TEST(PoolRulesTest, ALoopInsideALoopIsRefused) {
  Pool pool(2);
  const auto nothing = [](std::size_t, std::size_t) {};
  EXPECT_THROW(
      pool.for_ranges(2, 1, [&](std::size_t, std::size_t) { pool.for_ranges(2, 1, nothing); }),
      std::logic_error);
  EXPECT_NO_THROW(pool.for_ranges(2, 1, nothing));
}

TEST(PoolRulesTest, TheLastRangeOfAHugeCountDoesNotWrapAround) {
  Pool pool(2);
  constexpr std::size_t kMost = std::numeric_limits<std::size_t>::max();
  std::atomic<std::size_t> indices{0};
  std::atomic<std::size_t> calls{0};
  pool.for_ranges(kMost, kMost / 2 + 1, [&](std::size_t begin, std::size_t end) {
    indices += end - begin;
    ++calls;
  });
  EXPECT_EQ(indices, kMost);
  EXPECT_EQ(calls, 2U);
}

TEST(PoolRulesTest, WithoutAPoolTheCallerDoesTheWholeLoop) {
  std::vector<std::size_t> ranges;
  const auto keep = [&](std::size_t begin, std::size_t end) {
    ranges.push_back(begin);
    ranges.push_back(end);
  };
  for_ranges(nullptr, 0, 1, keep);
  EXPECT_TRUE(ranges.empty());
  for_ranges(nullptr, 9, 2, keep);
  EXPECT_EQ(ranges, (std::vector<std::size_t>{0, 9}));
}

}  // namespace
