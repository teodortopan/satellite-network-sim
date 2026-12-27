include(FetchContent)

# GoogleTest v1.18.0, pinned by release tarball hash. Downloaded into the
# build tree (<build>/_deps).
FetchContent_Declare(googletest
  URL https://github.com/google/googletest/releases/download/v1.18.0/googletest-1.18.0.tar.gz
  URL_HASH SHA256=6e3191c1455468b3fc35a417fb565c1c5071aee1b7e7f85e30cf48a98d37d8b5
  DOWNLOAD_EXTRACT_TIMESTAMP TRUE
  SYSTEM)
set(BUILD_GMOCK OFF CACHE BOOL "" FORCE)
set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)
FetchContent_MakeAvailable(googletest)

# Same sanitizer instrumentation as our code, none of our warnings.
satsim_enable_sanitizers(gtest)
satsim_enable_sanitizers(gtest_main)

include(GoogleTest)

add_subdirectory(support)
add_subdirectory(parallel)
add_subdirectory(core)
add_subdirectory(time)
add_subdirectory(frames)
add_subdirectory(ground)
add_subdirectory(orbit)
add_subdirectory(app_common)
add_subdirectory(propagate)
add_subdirectory(constellation)
add_subdirectory(constellation_app)
add_subdirectory(topology)
add_subdirectory(failure)
add_subdirectory(network)
add_subdirectory(routing)
add_subdirectory(topology_app)
add_subdirectory(routing_app)
add_subdirectory(failures_app)
