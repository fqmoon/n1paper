cmake_minimum_required(VERSION 3.20)
project(wasm_core LANGUAGES C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
set(SD_APP_VERSION "" CACHE STRING "SDK version injected by the workspace build")

option(SD_BUILD_TESTS "Build native Stroke codec tests" OFF)

set(SD_SOURCES
  src/sd.c
  src/stroke_context.c
  src/stroke.c
  src/stroke_point.c
  src/spatial_index.c
  src/algorithm.c
  src/timeline.c
  src/stroke_codec.c
)

if(NOT DEFINED EMSCRIPTEN AND NOT SD_BUILD_TESTS)
  message(FATAL_ERROR "This project must be built with Emscripten")
endif()

if(DEFINED EMSCRIPTEN)
  message(STATUS "Configuring for Emscripten / WASM")

  if(SD_APP_VERSION STREQUAL "")
    message(FATAL_ERROR "SD_APP_VERSION must be injected from packages/sdk/package.json")
  endif()

  add_executable(app ${SD_SOURCES})
  target_include_directories(app PRIVATE
    include/sd
    third_party
  )
  target_compile_definitions(app PRIVATE SD_APP_VERSION="${SD_APP_VERSION}")

  # define output files
  set_target_properties(app PROPERTIES
    OUTPUT_NAME "n1paper-core"
    # 后缀名写.js，不会生成.html文件了
    SUFFIX ".js"
  )

  target_link_options(app PRIVATE
    # as library
    "-sEXIT_RUNTIME=0"

    # es6 module
    "-sMODULARIZE=1"
    "-sEXPORT_ES6=1"

    # web envirment, no other glue code
    "-sENVIRONMENT=web"

    # memory
    "-sALLOW_MEMORY_GROWTH=1"
    "-sINITIAL_MEMORY=128MB"
    "-sMAXIMUM_MEMORY=2GB"
    "-sABORTING_MALLOC=0"		# malloc failed return NULL other than abort
  )

  set(MY_EXPORTED_FUNCTIONS
    "_malloc"
    "_free"
  )
  list(JOIN MY_EXPORTED_FUNCTIONS "," EXPORTED_FUNCTIONS_STR)
  # web js call c-funciton
  target_link_options(app PRIVATE
    "-sEXPORTED_FUNCTIONS=[${EXPORTED_FUNCTIONS_STR}]"
    "-sEXPORTED_RUNTIME_METHODS=['ccall','cwrap','UTF8ToString']"
  )
endif()

if(SD_BUILD_TESTS)
  enable_testing()
  add_executable(stroke_codec_test
    tests/stroke_codec_test.c
    ${SD_SOURCES}
  )
  target_include_directories(stroke_codec_test PRIVATE
    include/sd
    src
    third_party
  )
  target_compile_definitions(stroke_codec_test PRIVATE SD_APP_VERSION="test")
  target_link_libraries(stroke_codec_test PRIVATE m)
  add_test(NAME stroke_codec_test COMMAND stroke_codec_test)
endif()
