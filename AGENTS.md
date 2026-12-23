# INTENTION
Help me build a 2D browser game that feels like Spelunky 2, one small step at a time. I decide what gets built.

# RULES
1. Only implement what I ask. No extra UI, menus, HUD, text, sounds, effects, features or controls.
2. Follow Spelunky 2 behaviour as I describe it. If something is missing or unclear, search the reference folder first. If it isn't there, ASK ME. Never guess.
3. No code loops. Make the change, check it once. If it fails, stop, explain in plain words and ask.
4. Do all requested tasks in one go. Give a short plan, then continue without waiting for my OK. Ask only if something is missing or unclear.
5. When everything is done, list the changed files and how to test each task.
6. Keep numbers editable in one config file.
7. Do not create extra .md files or edit my PNGs.

# FILES
- The full game, with Modlunky and Overlunky, is in "Spelunky 2/" in the project root.
- Treat that folder as READ-ONLY reference. Never edit, move, delete or run anything in it.
- Add "Spelunky 2/" to .gitignore. My game must never load files from it directly or include it in a build.
- Extracted textures, if present, are in "Spelunky 2/Mods/Extracted/Data/Textures/".
- You may COPY only the PNGs and sounds needed for the current step into public/, in these folders: textures/characters, textures/world, textures/items, textures/monsters, textures/ui, sounds. Do not alter them.
- If the extracted folder or a file is missing, STOP and tell me. Do not download or generate textures or sounds.
- Keep code in src/, organized by purpose. No temporary or unused files.
- Make sure to check if you can find any logic or physics in the modlunky so that you don't need to guess on the physics or mechanics of real SPELUNKY 2, remember that the objective is to make a game that feels like SPELUNKY 2.

# REFERENCE VALUES
- Before asking me for a value, mechanic, sprite or sound, search "Spelunky 2/": Modlunky (Rust, JSON), Overlunky (Lua, docs) and the extracted files.
- Search only for what the current task needs. Don't read the whole folder.
- Tell me the file and line for every value you use.
- If a source is unclear, conflicts with my description, or is only a mod or example script, ask me. My description of how the game behaves wins.
- Do not copy code from those tools into my game.