#pragma once

#include <cstddef>
#include <functional>
#include <memory>

namespace satsim::parallel {

/// Work on one part of a loop: the indices begin .. end - 1, with begin < end.
using RangeBody = std::function<void(std::size_t begin, std::size_t end)>;

/// A fixed set of threads that share the work of a loop. The caller is one of them, so a pool
/// of one thread starts none and does everything in the caller. In the WebAssembly build,
/// which has no threads, every pool is one of one thread.
///
/// A pool is handed to whoever uses it: there is no global one, and no setting outside the
/// constructor's argument.
class Pool {
 public:
  /// A pool of `thread_count` threads, the caller included (0 counts as 1). Throws
  /// std::system_error if the system refuses a thread.
  explicit Pool(std::size_t thread_count);
  /// Waits for its threads to end.
  ~Pool();
  Pool(const Pool&) = delete;
  Pool& operator=(const Pool&) = delete;
  Pool(Pool&&) = delete;
  Pool& operator=(Pool&&) = delete;

  [[nodiscard]] std::size_t thread_count() const noexcept;

  /// Calls `body` on ranges of at most `grain` indices (0 counts as 1) that cover 0 .. count - 1,
  /// each index exactly once, on any thread and in any order, and returns when all are done. What
  /// the body wrote is then visible to the caller. With one thread, or when a single range covers
  /// everything, the caller calls body(0, count) itself. count 0: the body is not called.
  ///
  /// The result must not depend on how the ranges fall: a body reads what no other range
  /// writes, and writes only what belongs to its own indices.
  ///
  /// If a call of the body throws, no further range is started, and once the running ones have
  /// ended the exception (the first caught, if several) is thrown here. The pool stays usable.
  ///
  /// One loop at a time: a loop to share out that is asked for inside a body, or by a second
  /// thread meanwhile, is refused with std::logic_error.
  void for_ranges(std::size_t count, std::size_t grain, const RangeBody& body);

 private:
  class Threads;
  /// Null for a pool of one thread.
  std::unique_ptr<Threads> threads_;
};

/// for_ranges on `pool`, or, without one (nullptr), body(0, count) in the caller.
void for_ranges(Pool* pool, std::size_t count, std::size_t grain, const RangeBody& body);

}  // namespace satsim::parallel
