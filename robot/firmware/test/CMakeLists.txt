# Pruebas de la lógica en el PC, sin placa:
#   cmake -S robot/firmware/test -B build/robot && cmake --build build/robot && ctest --test-dir build/robot
cmake_minimum_required(VERSION 3.16)
project(meka_robot_tests CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(ArduinoJson GIT_REPOSITORY https://github.com/bblanchon/ArduinoJson.git GIT_TAG v7.4.2 GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(ArduinoJson)

add_library(meka INTERFACE)
target_include_directories(meka INTERFACE ../lib/meka/src)
target_link_libraries(meka INTERFACE ArduinoJson)
target_compile_options(meka INTERFACE -Wall -Wextra -fsanitize=address,undefined -fno-sanitize-recover=all)
target_link_options(meka INTERFACE -fsanitize=address,undefined)

enable_testing()
add_executable(logic logic.cpp)
target_link_libraries(logic meka)
add_test(NAME logic COMMAND logic)

add_executable(faces faces.cpp)  # Dibuja las caras en una imagen para verlas sin pantalla
target_link_libraries(faces meka)
add_test(NAME faces COMMAND faces ${CMAKE_CURRENT_BINARY_DIR}/caras.ppm)

add_executable(core_client core_client.cpp)  # Lo lanza tests/test_robot_firmware.py contra el núcleo real
target_link_libraries(core_client meka)
