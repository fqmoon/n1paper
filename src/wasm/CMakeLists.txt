cmake_minimum_required(VERSION 3.20)
project(wasm_core LANGUAGES C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

add_executable(app
  src/renderer_core.c
  src/triangle_math.c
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
  "_malloc"
  "_init_renderer"
  "_create_triangle"
  "_generate_scene_render_commands"
  "_get_render_commands"
  "_get_render_command_count"
  "_get_render_commands_size"
  "_get_scene_object_count"
  "_get_object_vertices"
  "_get_object_colors"
  "_get_object_vertex_count"
  "_get_object_color_count"
  "_cleanup_renderer"
)
list(JOIN MY_EXPORTED_FUNCTIONS "," EXPORTED_FUNCTIONS_STR)
# web js call c-funciton
target_link_options(app PRIVATE
  "-sEXPORTED_FUNCTIONS=[${EXPORTED_FUNCTIONS_STR}]"
  "-sEXPORTED_RUNTIME_METHODS=['ccall','cwrap']"
)
