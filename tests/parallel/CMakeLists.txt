# The thread pool. The tsan step of scripts/ci.sh runs these under ThreadSanitizer.
satsim_add_test(satsim_parallel_tests
  SOURCES pool_test.cpp
  DEPS satsim::parallel)
