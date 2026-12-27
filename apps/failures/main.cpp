// failures: a saved snapshot, the ground data, a failure file and settings in, the route of
// every city pair followed through time under each lane out as CSV. All the logic is in the
// satsim_failures_app library (run.hpp; batch.hpp for many runs), where the tests reach it.

#include <cstddef>
#include <exception>
#include <iostream>
#include <span>
#include <string_view>
#include <vector>

#include "failures/batch.hpp"

int main(int argc, char** argv) {
  try {
    std::ios::sync_with_stdio(false);
    const std::span<char*> raw(argv, static_cast<std::size_t>(argc));
    const std::span<char*> given = raw.subspan(raw.empty() ? 0 : 1);  // Without the name.
    const std::vector<std::string_view> args(given.begin(), given.end());
    return satsim::failures_app::program_main(args, std::cout, std::cerr);
  } catch (const std::exception& e) {
    std::cerr << "failures: " << e.what() << '\n';
    return 2;
  }
}
