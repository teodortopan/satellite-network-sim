# A thread pool. The lowest module: depends on nothing else of satsim. The WebAssembly build has
# no threads (pool.cpp), so nothing is linked for them there.
satsim_add_library(parallel SOURCES pool.cpp)
if(NOT EMSCRIPTEN)
  find_package(Threads REQUIRED)
  target_link_libraries(satsim_parallel PRIVATE Threads::Threads)
endif()
