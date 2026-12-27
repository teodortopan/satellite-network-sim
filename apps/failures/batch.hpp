#pragma once

#include <cstddef>
#include <filesystem>
#include <functional>
#include <iosfwd>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <variant>
#include <vector>

// Many runs of the failures program in one process (--batch), sharing what does not depend on
// the failures (inputs/shared.hpp). Every file a run writes is, byte for byte, the file of the
// same run on its own.

namespace satsim::failures_app {

/// One run of a batch.
struct BatchRun {
  /// The program's arguments, without its name: what run_main takes. --batch is not one.
  std::vector<std::string> arguments;
  /// Gets the run's standard output, then its standard error.
  std::filesystem::path summary;
  /// Gets {"exit": <status>, "wall_s": <seconds, one decimal>} once every other file of the run
  /// is closed; an older file there is removed before the run starts. So a status file means
  /// that the run's files are complete.
  std::optional<std::filesystem::path> status = std::nullopt;
};

using BatchOrError = std::variant<std::vector<BatchRun>, std::string>;

/// Reads a batch file: a JSON list of {"arguments": [strings], "summary": path, "status": path},
/// status optional. Refused, naming the run (from 1): anything else, an unknown key, an empty
/// path, an empty list.
[[nodiscard]] BatchOrError read_batch_file(const std::filesystem::path& path);

/// Test seams; never set by the program.
struct BatchHooks {
  /// Called with a run's index as the run starts; what it throws, the run throws.
  std::function<void(std::size_t)> before_run;
  /// Called with a run's index as soon as its status is written.
  std::function<void(std::size_t)> after_status;
};

/// Runs `runs` in order. A run that fails, whatever the reason, does not stop the others. After
/// each run a line {"run": <index from 0>, "exit": <status>, "wall_s": <seconds>} goes to `out`,
/// which is flushed. A run whose summary or status cannot be written counts as failed with exit 2,
/// with a message on `err`. Returns 0 if every run's status is 0, else 1.
[[nodiscard]] int run_batch(std::span<const BatchRun> runs, std::ostream& out, std::ostream& err,
                            const BatchHooks& hooks = {});

/// The program: --batch <file> alone runs a batch (returning run_batch's status, or 2 for a batch
/// file that is refused); any other arguments are one run's (run_main).
[[nodiscard]] int program_main(std::span<const std::string_view> args, std::ostream& out,
                               std::ostream& err);

}  // namespace satsim::failures_app
