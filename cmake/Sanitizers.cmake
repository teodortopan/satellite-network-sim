# Two sanitizer builds, applied to satsim targets and to GoogleTest so the whole test binary is
# instrumented consistently; GoogleTest gets only these flags, not satsim's warnings.
#   SATSIM_ENABLE_SANITIZERS         AddressSanitizer (with LeakSanitizer) + UndefinedBehaviorSanitizer
#   SATSIM_ENABLE_THREAD_SANITIZER   ThreadSanitizer, which cannot share a program with the first
if(SATSIM_ENABLE_SANITIZERS AND SATSIM_ENABLE_THREAD_SANITIZER)
  message(FATAL_ERROR
    "SATSIM_ENABLE_SANITIZERS and SATSIM_ENABLE_THREAD_SANITIZER cannot be combined")
endif()

set(SATSIM_SANITIZER_FLAGS
  -fsanitize=address,undefined
  -fno-sanitize-recover=all
  -fno-omit-frame-pointer)

function(satsim_enable_sanitizers target)
  if(SATSIM_ENABLE_SANITIZERS)
    target_compile_options(${target} PRIVATE ${SATSIM_SANITIZER_FLAGS})
    target_link_options(${target} PUBLIC -fsanitize=address,undefined)
  elseif(SATSIM_ENABLE_THREAD_SANITIZER)
    target_compile_options(${target} PRIVATE -fsanitize=thread -fno-omit-frame-pointer)
    target_link_options(${target} PUBLIC -fsanitize=thread)
  endif()
endfunction()
