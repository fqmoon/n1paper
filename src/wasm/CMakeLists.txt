cmake_minimum_required(VERSION 3.20)
project(wasm_core LANGUAGES C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

add_executable(app
  src/context.c
  src/command.c
  src/stroke.c
  src/scene.c
)

target_include_directories(app PRIVATE
  third_party/uthash
)

if(NOT DEFINED EMSCRIPTEN)
  message(FATAL_ERROR "This project must be built with Emscripten")
endif()
message(STATUS "Configuring for Emscripten / WASM")

# define output files
set_target_properties(app PROPERTIES
  OUTPUT_NAME "wasm_core"
  # 后缀名写.js，不会生成.html文件了
  SUFFIX ".js"
)

target_link_options(app PRIVATE
  # for debug
  "-O0"
  "-g3"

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
  "_CommandBuffer_new"
  "_CommandBuffer_get_data"
  "_CommandBuffer_get_commmand_count"
  "_CommandBuffer_get_command_size"
  "_Stroke_init"
  "_Stroke_add_point"
  "_Scene_clean"
  "_Scene_generate_render_commands"
  "_Scene_new"
  "_Scene_create_stroke"
  "_Scene_get_stroke"
)
list(JOIN MY_EXPORTED_FUNCTIONS "," EXPORTED_FUNCTIONS_STR)
# web js call c-funciton
target_link_options(app PRIVATE
  "-sEXPORTED_FUNCTIONS=[${EXPORTED_FUNCTIONS_STR}]"
  "-sEXPORTED_RUNTIME_METHODS=['ccall','cwrap']"
)
