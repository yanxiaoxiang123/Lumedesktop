cmake_policy(SET CMP0057 NEW)
cmake_path(ABSOLUTE_PATH UI_SOURCE NORMALIZE OUTPUT_VARIABLE ui_source_path)
cmake_path(ABSOLUTE_PATH UI_DESTINATION NORMALIZE OUTPUT_VARIABLE ui_destination_path)
cmake_path(IS_PREFIX ui_source_path "${ui_destination_path}" NORMALIZE destination_inside_source)
if(destination_inside_source)
  message(FATAL_ERROR "UI staging destination must be outside the source tree")
endif()
file(GLOB_RECURSE ui_files RELATIVE "${UI_SOURCE}" "${UI_SOURCE}/*")
set(staged_ui_files)
# Browser evidence can be written under ui/ when tests run from that directory.
# Keep it out of both the live UI and its recovery copy, including old stages.
set(ui_development_directories "(^|/)(build-artifacts|test-results|playwright-report|coverage|\\.cache|verification|evidence|tests|tools|node_modules)(/|$)")
file(GLOB_RECURSE previous_ui_files RELATIVE "${UI_DESTINATION}" "${UI_DESTINATION}/*")
# Stale player files must never return to the UI or its recovery copy.
# Keep icon masters for the artwork tools, outside the installed and recovery UI.
# Retired fonts (the light UI uses the system font stack) and unused icon sets
# stay in the source tree for provenance/tools but are never staged.
set(keep_music_desktop "^music-desktop(-[^/]+)?[.]js$")
set(excluded_ui "^(assets/music/|assets/manager-y2k/|assets/fonts/lume/|assets/icons/lume-rounded-v1/(clock|control-center|launchpad|music|quick-launch)-(default|selected)-[0-9]+[.]png$|assets/icons/lume-rounded-v1/back[.]svg$|music[-.]|assets/icons/lume-rounded-v1/[^/]+-256[.]png$|assets/island-preview/|assets/notifications/(off-work-squidward[.]|lume[.]png$)|vendor/notes-|notes[-.]|radial[.]|minimize[.]js$|compact-widget(s|-thumbnails)[.]js$|island-preview-controller[.]js$|dynamic-island-preview[.]html$|(daily-update-reminder|lume-modal)[.]js$)")
foreach(relative IN LISTS previous_ui_files)
  if(relative MATCHES "${ui_development_directories}" OR
     (relative MATCHES "${excluded_ui}" AND NOT relative MATCHES "${keep_music_desktop}"))
    file(REMOVE "${UI_DESTINATION}/${relative}")
  endif()
endforeach()
# A former build-time extractor lived at this path; never ship it as page code.
file(REMOVE "${UI_DESTINATION}/extract-reference.mjs")
# Local browser mockup uses a development-only wallpaper route.
file(REMOVE "${UI_DESTINATION}/dynamic-island-preview.html")
file(REMOVE "${UI_DESTINATION}/theme.css")
# Incremental builds may still contain files from retired management pages.
# Remove only the known staged files that no longer exist in this source tree.
foreach(obsolete IN ITEMS island-customization.js account.js settings-account-protocol.js
    icons.js assets/black-texture.webp assets/sources/settings-account-icons.md)
  if(NOT EXISTS "${UI_SOURCE}/${obsolete}")
    file(REMOVE "${UI_DESTINATION}/${obsolete}")
  endif()
endforeach()
foreach(relative IN LISTS ui_files)
  if(relative STREQUAL "dynamic-island-preview.html" OR
     (relative MATCHES "${excluded_ui}" AND NOT relative MATCHES "${keep_music_desktop}"))
    continue()
  endif()
  if(relative MATCHES "${ui_development_directories}" OR relative MATCHES "\\.test\\.")
    continue()
  endif()
  if(NOT relative STREQUAL "assets/weather/locations.json" AND NOT relative MATCHES "\\.(html|css|js|mjs|png|jpg|jpeg|svg|webp|ttf|otf|woff|woff2)$" AND NOT relative MATCHES "^assets/sources/.*\\.md$" AND NOT relative MATCHES "^assets/.*(OFL|LICENSE)[^/]*\\.txt$")
    continue()
  endif()
  get_filename_component(parent "${relative}" DIRECTORY)
  file(MAKE_DIRECTORY "${UI_DESTINATION}/${parent}")
  file(COPY_FILE "${UI_SOURCE}/${relative}" "${UI_DESTINATION}/${relative}" ONLY_IF_DIFFERENT)
  list(APPEND staged_ui_files "${relative}")
endforeach()
# Remove stale files from earlier incremental stages. Only files inside the
# dedicated staging destination are touched; payload-manifest.txt is rewritten
# below. This keeps the incremental file set identical to a clean stage.
foreach(relative IN LISTS previous_ui_files)
  if(relative STREQUAL "payload-manifest.txt")
    continue()
  endif()
  list(FIND staged_ui_files "${relative}" staged_index)
  if(staged_index EQUAL -1 AND EXISTS "${UI_DESTINATION}/${relative}" AND
     (relative STREQUAL "assets/weather/locations.json" OR
      relative MATCHES "\\.(html|css|js|mjs|png|jpg|jpeg|svg|webp|ttf|otf|woff|woff2)$" OR
      relative MATCHES "^assets/sources/.*\\.md$" OR relative MATCHES "^assets/.*(OFL|LICENSE)[^/]*\\.txt$"))
    file(REMOVE "${UI_DESTINATION}/${relative}")
  endif()
endforeach()
string(JOIN "\n" ui_payload ${staged_ui_files})
file(WRITE "${UI_DESTINATION}/payload-manifest.txt" "${ui_payload}\n")
if(DEFINED UI_INTEGRITY_HEADER)
  set(integrity_rows "")
  foreach(relative IN LISTS staged_ui_files)
    file(SHA256 "${UI_DESTINATION}/${relative}" digest)
    file(SIZE "${UI_DESTINATION}/${relative}" bytes)
    string(APPEND integrity_rows "    {L\"${relative}\", ${bytes}ULL, \"${digest}\"},\n")
  endforeach()
  string(SHA256 integrity_id "${integrity_rows}")
  get_filename_component(integrity_directory "${UI_INTEGRITY_HEADER}" DIRECTORY)
  file(MAKE_DIRECTORY "${integrity_directory}")
  file(WRITE "${UI_INTEGRITY_HEADER}.tmp" "// Generated from the exact staged UI; never read hashes from the installation.\ninline constexpr char UiIntegrityId[] = \"${integrity_id}\";\ninline const std::vector<UiIntegrityEntry> UiIntegrityEntries{\n${integrity_rows}};\n")
  file(COPY_FILE "${UI_INTEGRITY_HEADER}.tmp" "${UI_INTEGRITY_HEADER}" ONLY_IF_DIFFERENT)
endif()
