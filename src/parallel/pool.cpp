#include "satsim/parallel/pool.hpp"

#include <algorithm>
#include <cstddef>
#include <memory>

// GitHub Pages cannot send the headers a page needs to run WebAssembly threads, so that build
// has the serial path only, and no thread code to compile or link.
#ifndef __EMSCRIPTEN__
#include <condition_variable>
#include <cstdint>
#include <exception>
#include <mutex>
#include <stdexcept>
#include <stop_token>
#include <thread>
#include <utility>
#include <vector>
#endif

namespace satsim::parallel {

#ifndef __EMSCRIPTEN__

// The pool's own threads and the loop they work on. Everything the threads share is read and
// written with `mutex_` held; taking a range is so short, against the work of one, that the
// threads hardly ever wait for each other.
class Pool::Threads {
 public:
  explicit Threads(std::size_t extra_threads) {
    workers_.reserve(extra_threads);
    for (std::size_t i = 0; i < extra_threads; ++i) {
      workers_.emplace_back([this](const std::stop_token& stop) { serve(stop); });
    }
  }

  [[nodiscard]] std::size_t count() const noexcept { return workers_.size(); }

  void run(std::size_t count, std::size_t grain, const RangeBody& body) {
    {
      const std::scoped_lock lock(mutex_);
      if (body_ != nullptr) {
        throw std::logic_error("a thread pool runs one loop at a time");
      }
      body_ = &body;
      count_ = count;
      grain_ = grain;
      next_ = 0;
      failure_ = nullptr;
      ++loop_;
    }
    loop_started_.notify_all();
    take_ranges();
    std::unique_lock lock(mutex_);
    // The caller found no range left, so what remains is running in the workers. One that has
    // not woken yet will find nothing to do, and need not be waited for.
    ranges_done_.wait(lock, [this] { return running_ == 0; });
    body_ = nullptr;
    if (failure_) {
      std::rethrow_exception(std::exchange(failure_, nullptr));
    }
  }

 private:
  // What a worker does until the pool ends: wait for a loop it has not seen, help with it.
  void serve(const std::stop_token& stop) {
    std::uint64_t seen = 0;
    while (true) {
      {
        std::unique_lock lock(mutex_);
        if (!loop_started_.wait(lock, stop, [&] { return loop_ != seen; })) {
          return;  // The pool ends.
        }
        seen = loop_;
      }
      take_ranges();
    }
  }

  // Runs ranges of the current loop until none is left.
  void take_ranges() {
    std::unique_lock lock(mutex_);
    while (next_ < count_) {
      const std::size_t begin = next_;
      const std::size_t end = begin + std::min(grain_, count_ - begin);
      next_ = end;
      ++running_;
      const RangeBody& body = *body_;  // Outlives the range: run() waits for running_ == 0.
      lock.unlock();
      std::exception_ptr failure;
      try {
        body(begin, end);
      } catch (...) {
        failure = std::current_exception();
      }
      lock.lock();
      --running_;
      if (failure) {
        next_ = count_;  // Start no further range.
        if (!failure_) {
          failure_ = std::move(failure);
        }
      }
    }
    if (running_ == 0) {
      ranges_done_.notify_one();
    }
  }

  std::mutex mutex_;
  /// run() has set up a new loop.
  std::condition_variable_any loop_started_;
  /// No range is running, and none is left.
  std::condition_variable ranges_done_;

  /// The current loop. `next_` is the first index no thread has taken; next_ == count_ when
  /// none is left, which is also so between loops.
  const RangeBody* body_ = nullptr;  ///< Null between loops.
  std::size_t count_ = 0;
  std::size_t grain_ = 1;
  std::size_t next_ = 0;
  /// Ranges being worked on.
  std::size_t running_ = 0;
  /// The first exception a range of the current loop threw.
  std::exception_ptr failure_;
  /// Counts the loops, so that a worker helps with each at most once.
  std::uint64_t loop_ = 0;

  /// Last, so that it is destroyed first: a jthread asks its thread to stop and waits for it,
  /// while everything above still exists. That holds too if the constructor cannot start them
  /// all.
  std::vector<std::jthread> workers_;
};

Pool::Pool(std::size_t thread_count)
    : threads_(thread_count > 1 ? std::make_unique<Threads>(thread_count - 1) : nullptr) {}

std::size_t Pool::thread_count() const noexcept {
  return threads_ == nullptr ? 1 : threads_->count() + 1;
}

void Pool::for_ranges(std::size_t count, std::size_t grain, const RangeBody& body) {
  if (count == 0) {
    return;
  }
  grain = std::max<std::size_t>(grain, 1);
  if (threads_ == nullptr || count <= grain) {
    body(0, count);
    return;
  }
  threads_->run(count, grain, body);
}

#else

class Pool::Threads {};

Pool::Pool(std::size_t /*thread_count*/) {}

std::size_t Pool::thread_count() const noexcept { return 1; }

void Pool::for_ranges(std::size_t count, std::size_t /*grain*/, const RangeBody& body) {
  if (count > 0) {
    body(0, count);
  }
}

#endif

Pool::~Pool() = default;

void for_ranges(Pool* pool, std::size_t count, std::size_t grain, const RangeBody& body) {
  if (pool != nullptr) {
    pool->for_ranges(count, grain, body);
  } else if (count > 0) {
    body(0, count);
  }
}

}  // namespace satsim::parallel
