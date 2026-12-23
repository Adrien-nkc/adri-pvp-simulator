meta = {
    name = "Playground",
    version = "1.1",
    description = "Void test room: borders, destructible blocks, all weapons and NPCs",
    author = ""
}

-- ==================== CONFIG ====================
-- Level used by the "auto-build" option. The manual button works on ANY level.
local TARGET_THEME = THEME.DWELLING
local TARGET_LEVEL = 1 -- World 1-1

-- Tile types used to build the map.
local BORDER_TYPE = ENT_TYPE.FLOOR_BORDERTILE          -- indestructible gray stone perimeter
local FLOOR_TYPE = ENT_TYPE.FLOOR_GENERIC              -- normal floor tiles
local BLOCK_TYPE = ENT_TYPE.ACTIVEFLOOR_PUSHBLOCK      -- destructible blocks
-- Try ENT_TYPE.FLOOR_GENERIC instead of BLOCK_TYPE for plain diggable dirt tiles.

local ITEM_SPACING = 1.35 -- tiles between weapons/NPCs (auto-shrinks if level is narrow)

-- All equippable weapons + bomb/rope, left to right on the floor.
local WEAPONS = {
    ENT_TYPE.ITEM_WHIP,
    ENT_TYPE.ITEM_WHIP_FLAME,
    ENT_TYPE.ITEM_SHOTGUN,
    ENT_TYPE.ITEM_PLASMACANNON,
    ENT_TYPE.ITEM_FREEZERAY,
    ENT_TYPE.ITEM_CROSSBOW,
    ENT_TYPE.ITEM_HOUYIBOW,
    ENT_TYPE.ITEM_SCEPTER,
    ENT_TYPE.ITEM_MACHETE,
    ENT_TYPE.ITEM_EXCALIBUR,
    ENT_TYPE.ITEM_BROKENEXCALIBUR,
    ENT_TYPE.ITEM_BIG_SPEAR,
    ENT_TYPE.ITEM_TOTEM_SPEAR,
    ENT_TYPE.ITEM_LION_SPEAR,
    ENT_TYPE.ITEM_JUNGLE_SPEAR_DAMAGING,
    ENT_TYPE.ITEM_WEBGUN,
    ENT_TYPE.ITEM_CLONEGUN,
    ENT_TYPE.ITEM_BOOMERANG,
    ENT_TYPE.ITEM_BOMB,
    ENT_TYPE.ITEM_ROPE,
}

-- Every playable character as an NPC, left to right on the floor.
local NPCS = {
    ENT_TYPE.CHAR_AMAZON,
    ENT_TYPE.CHAR_ANA_SPELUNKY,
    ENT_TYPE.CHAR_AU,
    ENT_TYPE.CHAR_BANDA,
    ENT_TYPE.CHAR_CLASSIC_GUY,
    ENT_TYPE.CHAR_COCO_VON_DIAMONDS,
    ENT_TYPE.CHAR_COLIN_NORTHWARD,
    ENT_TYPE.CHAR_DEMI_VON_DIAMONDS,
    ENT_TYPE.CHAR_DIRK_YAMAOKA,
    ENT_TYPE.CHAR_EGGPLANT_CHILD,
    ENT_TYPE.CHAR_GREEN_GIRL,
    ENT_TYPE.CHAR_GUY_SPELUNKY,
    ENT_TYPE.CHAR_HIREDHAND,
    ENT_TYPE.CHAR_LISE_SYSTEM,
    ENT_TYPE.CHAR_MANFRED_TUNNEL,
    ENT_TYPE.CHAR_MARGARET_TUNNEL,
    ENT_TYPE.CHAR_OTAKU,
    ENT_TYPE.CHAR_PILOT,
    ENT_TYPE.CHAR_PRINCESS_AIRYN,
    ENT_TYPE.CHAR_ROFFY_D_SLOTH,
    ENT_TYPE.CHAR_TINA_FLAN,
    ENT_TYPE.CHAR_VALERIE_CRUMP,
}
-- ==================================================

local function is_player_uid(uid)
    if type(players) ~= "table" and type(players) ~= "userdata" then return false end
    for i = 1, #players do
        if players[i].uid == uid then return true end
    end
    return false
end

local function remove_tile(x, y, layer)
    local uid = get_grid_entity_at(x, y, layer)
    if uid == -1 then return end
    if type(destroy_grid) == "function" then
        destroy_grid(uid)
        return
    end
    local ent = get_entity(uid)
    if ent and ent.destroy then
        ent:destroy()
        return
    end
    if type(kill_entity) == "function" then
        kill_entity(uid)
    end
end

local function clear_level(w, h)
    -- Remove every grid tile (floor, walls, traps, doors) on both layers.
    for _, layer in ipairs({ LAYER.FRONT, LAYER.BACK }) do
        for y = 0, h - 1 do
            for x = 0, w - 1 do
                remove_tile(x, y, layer)
            end
        end
    end
    -- Kill every entity except the players (items, monsters, decorations, FX).
    if type(get_entities_by) ~= "function" then
        print("[Playground] get_entities_by missing, skipping entity cleanup")
        return
    end
    if type(kill_entity) ~= "function" then
        print("[Playground] kill_entity missing, skipping entity cleanup")
        return
    end
    for _, uid in ipairs(get_entities_by(0, MASK.ANY, LAYER.BOTH)) do
        if not is_player_uid(uid) then
            kill_entity(uid)
        end
    end
end

local function spawn_item_on_floor(ent_type, x, floorY)
    if type(spawn_entity_snapped_to_floor) == "function" then
        spawn_entity_snapped_to_floor(ent_type, x, floorY - 1, LAYER.FRONT)
    elseif type(spawn_entity) == "function" then
        spawn_entity(ent_type, x, floorY - 1, LAYER.FRONT, 0, 0)
    end
end

local function build_playground()
    -- Required API checks: abort cleanly instead of crashing.
    if type(get_grid_entity_at) ~= "function" or
       type(get_entity) ~= "function" or
       type(spawn_grid_entity) ~= "function" then
        print("[Playground] required API missing (get_grid_entity_at/get_entity/spawn_grid_entity), aborting")
        return
    end
    if type(state) ~= "table" and type(state) ~= "userdata" then
        print("[Playground] no state, aborting")
        return
    end

    local w = state.width * CONST.ROOM_WIDTH
    local h = state.height * CONST.ROOM_HEIGHT
    local floorY = h - 2 -- floor tile row; border occupies the last row

    print("[Playground] building " .. w .. "x" .. h .. " tiles")
    clear_level(w, h)

    -- Border ring around the whole level.
    for x = 0, w - 1 do
        spawn_grid_entity(BORDER_TYPE, x, 0, LAYER.FRONT)
        spawn_grid_entity(BORDER_TYPE, x, h - 1, LAYER.FRONT)
    end
    for y = 1, h - 2 do
        spawn_grid_entity(BORDER_TYPE, 0, y, LAYER.FRONT)
        spawn_grid_entity(BORDER_TYPE, w - 1, y, LAYER.FRONT)
    end

    -- One floor row across the interior.
    for x = 1, w - 2 do
        spawn_grid_entity(FLOOR_TYPE, x, floorY, LAYER.FRONT)
    end

    -- Destructible block wall on the left side, sitting on the floor.
    local blockHeights = { 4, 3, 4, 2, 3, 4, 2, 3 }
    for i, bh in ipairs(blockHeights) do
        for dy = 1, bh do
            spawn_grid_entity(BLOCK_TYPE, 2 + i - 1, floorY - dy, LAYER.FRONT)
        end
    end
    -- A few loose blocks further right for variety.
    spawn_grid_entity(BLOCK_TYPE, 12, floorY - 2, LAYER.FRONT)
    spawn_grid_entity(BLOCK_TYPE, 13, floorY - 1, LAYER.FRONT)
    spawn_grid_entity(BLOCK_TYPE, 14, floorY - 3, LAYER.FRONT)

    -- Weapons then NPCs, spaced along the floor. Shrink spacing if needed.
    local startX = 16
    local total = #WEAPONS + #NPCS
    local avail = (w - 2) - startX - 2
    local spacing = math.min(ITEM_SPACING, avail / total)
    local x = startX
    for _, t in ipairs(WEAPONS) do
        spawn_item_on_floor(t, x + 0.5, floorY)
        x = x + spacing
    end
    for _, t in ipairs(NPCS) do
        spawn_item_on_floor(t, x + 0.5, floorY)
        x = x + spacing
    end

    -- Exit door at the far right of the floor, back to base camp.
    if type(spawn_door) == "function" then
        spawn_door(w - 3, floorY - 1, LAYER.FRONT, 1, 1, THEME.BASE_CAMP)
    else
        print("[Playground] spawn_door missing, no exit door placed")
    end

    print("[Playground] done")
end

-- Manual trigger: Overlunky options menu -> "Playground: build now".
-- Works on whatever level you are currently in.
if type(register_option_button) == "function" then
    register_option_button("pg_build", "Playground: build now", function()
        build_playground()
    end)
else
    print("[Playground] register_option_button missing, no manual button")
end

-- Optional auto-build on the target level only. OFF by default.
if type(register_option_bool) == "function" then
    register_option_bool("pg_armed", "Playground: auto-build on " .. tostring(TARGET_LEVEL),
        "Rebuild the level as the playground when it loads", false)
end

set_callback(function()
    if options.pg_armed and
       state.theme == TARGET_THEME and
       state.level == TARGET_LEVEL then
        build_playground()
    end
end, ON.LEVEL)
