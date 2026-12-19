# SPDX-FileCopyrightText: 2026 azzinder
#
# SPDX-License-Identifier: AGPL-3.0-or-later

# Session's library (libsession-util) for Erevos+ on a computer: the same library the phone has
# (libsession-util-android, which wraps it for Kotlin), built here into one C library,
# erevos_session, with one JSON call (shim.cpp) that desktop/session/ loads with koffi. Its source is
# given as LIBSESSION_UTIL_DIR, at the commit the phone's library pins (build-session-desktop.sh).

cmake_minimum_required(VERSION 3.20)
project(erevos_session LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_CXX_VISIBILITY_PRESET hidden)
set(CMAKE_C_VISIBILITY_PRESET hidden)
set(CMAKE_VISIBILITY_INLINES_HIDDEN ON)

set(LIBSESSION_UTIL_DIR "" CACHE PATH "libsession-util's source, with its submodules")
if(NOT EXISTS "${LIBSESSION_UTIL_DIR}/CMakeLists.txt")
  message(FATAL_ERROR "LIBSESSION_UTIL_DIR must name libsession-util's source")
endif()

# Built into this library alone: static, every dependency with it, no networking of its own (the
# onion requests are desktop/session/net.js's), no tests.
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(BUILD_STATIC_DEPS ON CACHE BOOL "" FORCE)
set(STATIC_BUNDLE OFF CACHE BOOL "" FORCE)
set(ENABLE_NETWORKING OFF CACHE BOOL "" FORCE)
set(ENABLE_NETWORKING_SROUTER OFF CACHE BOOL "" FORCE)
set(WITH_TESTS OFF CACHE BOOL "" FORCE)
set(LIBSESSION_INSTALL OFF CACHE BOOL "" FORCE)
set(SUBMODULE_CHECK OFF CACHE BOOL "" FORCE)
set(USE_LTO OFF CACHE BOOL "" FORCE)
# The C++ library inside it, except on a Mac, where macOS's own is always there.
if(APPLE)
  set(STATIC_LIBSTD OFF CACHE BOOL "" FORCE)
else()
  set(STATIC_LIBSTD ON CACHE BOOL "" FORCE)
endif()
add_subdirectory("${LIBSESSION_UTIL_DIR}" libsession EXCLUDE_FROM_ALL)

add_library(erevos_session SHARED shim.cpp)
target_link_libraries(erevos_session PRIVATE libsession::config libsession::crypto libsodium::sodium-internal nlohmann_json::nlohmann_json)
target_compile_definitions(erevos_session PRIVATE EREVOS_SESSION_BUILD)
if(WIN32)
  # One DLL with nothing beside it: the C++ runtime inside.
  target_link_options(erevos_session PRIVATE -static -static-libgcc -static-libstdc++)
  set_target_properties(erevos_session PROPERTIES PREFIX "")
elseif(NOT APPLE)
  target_link_options(erevos_session PRIVATE -static-libgcc -static-libstdc++ -Wl,--exclude-libs,ALL)
endif()
