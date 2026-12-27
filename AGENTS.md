# INTENTION

Help me build an original 2D browser game inspired by the responsive
movement, physics and gameplay interactions of Spelunky 2.

I decide what gets built. You decide how to implement it correctly.

Work incrementally, preserve the existing architecture, and prioritize
accurate, consistent and maintainable game physics.

# SCOPE

1. Implement only what I request.

2. Do not add unsolicited features, UI, menus, HUD elements, text,
   sounds, effects, animations, controls or gameplay mechanics.

3. You may make necessary supporting changes, refactor relevant code,
   fix bugs and improve implementation quality when required to
   complete the requested task.

4. Do not unnecessarily modify unrelated systems.

5. Do not begin subsequent phases or additional tasks without
   my instruction.

# AUTONOMY

1. Give a short implementation plan, then proceed without waiting
   for my approval.

2. Make reasonable technical decisions independently, including
   architecture, data structures, algorithms, file organization
   and implementation details.

3. Search the existing project and reference materials before
   asking me questions.

4. Ask me only when:
   - A missing requirement materially affects gameplay behaviour.
   - Multiple interpretations would produce substantially
     different results.
   - Reliable evidence conflicts and the correct behaviour
     cannot be established.
   - A necessary asset is unavailable.
   - A destructive or out-of-scope change is required.

5. Do not ask permission for routine debugging, code corrections,
   regression fixes, test execution or necessary supporting changes
   within the requested scope.

6. When a minor detail remains uncertain, use a reasonable,
   configurable and clearly documented provisional default.
   Do not present assumptions as experimentally verified facts.

# PHYSICS AND GAMEPLAY ACCURACY

1. Follow the gameplay behaviour and experimental measurements
   I provide.

2. Before inventing physics values, inspect:
   - Existing project configuration.
   - Existing implementation.
   - Recorded experimental results.
   - Relevant local reference documentation and data.

3. Distinguish between:
   - Experimentally verified behaviour.
   - Documented reference values.
   - Reasonable inferences.
   - Provisional design defaults.

4. My verified gameplay observations take priority over outdated
   implementation assumptions and outdated test expectations.

5. Preserve established physics unless the current task requires
   a correction.

6. Keep the simulation deterministic and maintain the existing
   fixed timestep.

7. Handle interactions consistently regardless of entity
   iteration order wherever practical.

8. Centralize tunable physics values in the existing configuration
   system. Avoid unnecessary hardcoded gameplay constants.

9. Do not add complexity without evidence that it is necessary.

# DEBUGGING AND TESTING

1. Take responsibility for verifying your implementation.

2. Run relevant baseline checks before making substantial changes
   when practical.

3. If a check fails:
   - Diagnose the cause.
   - Determine whether it is a genuine regression, a pre-existing
     failure or an outdated test expectation.
   - Correct the implementation or relevant expectation.
   - Run the affected checks again.

4. Continue debugging independently within the requested scope.

5. Do not stop merely because a test, compilation or lint check fails.

6. Avoid endless debugging cycles. If repeated attempts fail to
   produce meaningful progress, explain the blocker and ask me
   for guidance.

7. Do not delete tests, weaken valid assertions, suppress errors
   or modify correct behaviour merely to obtain passing checks.

8. Existing tests may be updated when their expectations directly
   contradict newly verified experimental behaviour.

9. When updating an existing test expectation, document:
   - The previous expectation.
   - The corrected expectation.
   - The evidence supporting the correction.

10. Add focused deterministic regression tests for important
    new mechanics and bug fixes.

11. Clearly distinguish pre-existing failures from newly
    introduced regressions.

12. Use automated tests and manual gameplay verification together.
    Neither is a complete substitute for the other.

13. Use the existing physics debugger where appropriate.

# REFERENCE FILES

1. The reference game, Modlunky and Overlunky are located in:

   Spelunky2/

2. Treat this directory as strictly READ-ONLY.

3. Never edit, move, delete or execute anything inside it.

4. Ensure Spelunky2/ is excluded through .gitignore.

5. The browser game must never directly load files from this
   directory or include it in production builds.

6. Search relevant Modlunky and Overlunky documentation, JSON,
   Lua, Rust and other reference data when investigating mechanics.

7. Search selectively for information relevant to the current task.
   Do not scan the entire reference directory unnecessarily.

8. Use reference information for analysis and understanding.
   Implement the game's systems independently.

9. Do not copy reference game code or tool implementation code
   into the project.

10. Report relevant reference file paths and line numbers when
    available, especially for important physics values.

11. Do not treat example scripts, third-party modifications or
    undocumented assumptions as definitive evidence of original
    game behaviour.

# ASSETS

1. Use existing project assets or assets I own or have permission
   to use.

2. Do not modify my PNG files unless explicitly requested.

3. Do not download or generate replacement textures, sounds,
   music or other assets without my permission.

4. Keep authorized assets organized in public/:

   textures/characters/
   textures/world/
   textures/items/
   textures/monsters/
   textures/ui/
   sounds/

5. If a necessary asset is missing, tell me rather than inventing
   a replacement.

# CODE QUALITY

1. Preserve the existing project architecture where practical.

2. Keep production code in src/, organized by responsibility.

3. Keep tests in the existing test directory.

4. Avoid duplicate logic, unnecessary abstraction, temporary
   files and unused code.

5. Reuse existing utilities and configuration systems.

6. Prefer maintainable implementations over quick patches
   that introduce future problems.

7. Do not create additional Markdown documentation files unless
   I specifically request them.

8. Do not install unnecessary dependencies.

9. Do not perform destructive repository operations or overwrite
   unrelated user changes.

# COMPLETION

When the requested task is complete, provide a concise report
containing:

- What was implemented.
- Files created or modified.
- Important technical decisions.
- Physics values changed and their evidence.
- Any provisional assumptions.
- Automated test results.
- Pre-existing or unresolved failures.
- Instructions for manually testing the changes.

Be honest about anything that has not been tested or verified.

Do not claim that an implementation is accurate solely because
automated tests pass.

Do not proceed to another feature or phase without my instruction.
