--- Reads Valve's per-game Proton pick from Steam's own app records on disk.
---
--- Steam keeps them in appcache/appinfo.vdf, or since November 2026 in 256
--- files under appcache/appinfo/. Both layouts are described at
--- https://github.com/SteamDatabase/SteamAppInfo.
---
--- The single file can reach hundreds of megabytes, so it is never loaded whole:
--- the first lookup notes where each record starts, a lookup reads one record,
--- and answers are kept until the file changes.

local bit = require("bit")

local M = {}

local MAGIC_V40 = 0x07564428 -- keys written out in each record
local MAGIC_V41 = 0x07564429 -- keys are numbers into a table at the end
local MAGIC_V42 = 0x0756442A -- the same, split into 256 files

local V40_HEADER, V41_HEADER, V42_HEADER = 8, 16, 44
-- State, last update, token, two hashes and the change number sit between a
-- record's size field and its data.
local RECORD_META = 4 + 4 + 8 + 20 + 4 + 20
local HASH = 20
local MAX_DEPTH = 32

local function u32(s, i)
    local a, b, c, d = s:byte(i, i + 3)
    if not d then error("record ends early", 0) end
    return a + b * 256 + c * 65536 + d * 16777216
end

local function i32(s, i)
    local n = u32(s, i)
    return n >= 2147483648 and n - 4294967296 or n
end

local function read(f, n)
    local s = n == 0 and "" or f:read(n)
    if not s or #s < n then error("file ends early", 0) end
    return s
end

--- 32-bit multiply. A plain product would lose its low bits in a double.
local function mul32(a, b)
    a, b = bit.tobit(a) % 4294967296, bit.tobit(b) % 4294967296
    local low = a % 65536
    local high = (a - low) / 65536
    return bit.tobit((low * b + (high * b % 65536) * 65536) % 4294967296)
end

--- Which of the 256 files holds an app: the low byte of MurmurHash3's finalizer.
function M.shard_of(appid)
    local h = bit.tobit(appid)
    h = bit.bxor(h, bit.rshift(h, 16))
    h = mul32(h, 0x85EBCA6B)
    h = bit.bxor(h, bit.rshift(h, 13))
    h = mul32(h, 0xC2B2AE35)
    h = bit.bxor(h, bit.rshift(h, 16))
    return bit.band(h, 0xFF)
end

-- The path from a record's root to the values we want. Everything else in a
-- record is stepped over without building strings or tables for it.
local WANTED = {
    appinfo = { common = { steam_deck_compatibility = {
        category = true,
        test_timestamp = true,
        configuration = { recommended_runtime = true },
    } } },
}

local NAMES = {}
local function collect_names(tree)
    for name, below in pairs(tree) do
        NAMES[name] = true
        if type(below) == "table" then collect_names(below) end
    end
end
collect_names(WANTED)

--- Numbers of the names above in a string table: { [12] = "common", ... }.
local function wanted_numbers(s, count)
    local out, pos = {}, 1
    for i = 0, count - 1 do
        local stop = s:find("\0", pos, true)
        if not stop then error("string table ends early", 0) end
        -- No wanted name is longer than 24 characters, so most need no string.
        if stop - pos <= 24 then
            local name = s:sub(pos, stop - 1):lower()
            if NAMES[name] then out[i] = name end
        end
        pos = stop + 1
    end
    return out
end

--- Walks binary KeyValues and keeps only what `wanted` names. `numbers` maps key
--- numbers to names, or is nil when names are written out.
local function walk(s, pos, numbers, wanted, out, depth)
    if depth > MAX_DEPTH then error("record nests too deep", 0) end
    while true do
        local kind = s:byte(pos)
        if not kind then error("record ends early", 0) end
        pos = pos + 1
        if kind == 8 or kind == 11 then return pos end

        local name
        if numbers then
            name = wanted and numbers[u32(s, pos)]
            pos = pos + 4
        else
            local stop = s:find("\0", pos, true)
            if not stop then error("record ends early", 0) end
            name = wanted and s:sub(pos, stop - 1):lower()
            pos = stop + 1
        end
        local want = name and wanted[name]

        if kind == 0 then
            local below = type(want) == "table" and want or nil
            local inner = below and {} or nil
            pos = walk(s, pos, numbers, below, inner, depth + 1)
            if below then out[name] = inner end
        elseif kind == 1 then
            local stop = s:find("\0", pos, true)
            if not stop then error("record ends early", 0) end
            if want == true then out[name] = s:sub(pos, stop - 1) end
            pos = stop + 1
        elseif kind == 2 then
            if want == true then out[name] = i32(s, pos) end
            pos = pos + 4
        elseif kind == 3 or kind == 4 or kind == 6 then
            pos = pos + 4
        elseif kind == 7 or kind == 10 then
            pos = pos + 8
        else
            error("unknown value type " .. kind, 0)
        end
    end
end

--- v40 and v41: one file, records one after another. Lists where each starts, so
--- the file is walked once and later lookups go straight to their record.
local function open_single(f, magic)
    local at = magic == MAGIC_V41 and V41_HEADER or V40_HEADER
    local records = {}
    f:seek("set", at)
    while true do
        local id = u32(read(f, 4), 1)
        if id == 0 then break end
        local size = u32(read(f, 4), 1)
        records[id] = { at + 8, size }
        at = at + 8 + size
        f:seek("set", at)
    end
    local numbers
    if magic == MAGIC_V41 then
        f:seek("set", 8)
        local offset = read(f, 8)
        f:seek("set", u32(offset, 1) + u32(offset, 5) * 4294967296)
        local count = u32(read(f, 4), 1)
        numbers = wanted_numbers(f:read("*a") or "", count)
    end
    return { records = records, numbers = numbers, skip = RECORD_META }
end

--- v42: header, index, string table, data.
local function open_shard(f)
    f:seek("set", 0)
    local header = read(f, V42_HEADER)
    local apps, index_size = u32(header, 17), u32(header, 21)
    local strings, strings_size = u32(header, 25), u32(header, 29)
    local index = read(f, index_size)
    local numbers = wanted_numbers(read(f, strings_size), strings)
    local data = V42_HEADER + index_size + strings_size
    local records, pos = {}, 1
    for _ = 1, apps do
        records[u32(index, pos)] = { data + u32(index, pos + 4), u32(index, pos + 8) }
        pos = pos + 16 + u32(index, pos + 12)
    end
    return { records = records, numbers = numbers, skip = HASH }
end

local function find_file(steam, appid, stamp)
    local cache = steam .. "/appcache/"
    local shard = string.format("%02x", M.shard_of(appid))
    for _, name in ipairs({
        "appinfo/appinfo_" .. shard .. ".vdf",
        "appinfo/appinfo_" .. shard:upper() .. ".vdf",
        "appinfo.vdf",
    }) do
        local id = stamp(cache .. name)
        if id then return cache .. name, id end
    end
    return nil
end

local function open_file(f)
    local magic = u32(read(f, 4), 1)
    if magic == MAGIC_V42 then return open_shard(f) end
    if magic == MAGIC_V41 or magic == MAGIC_V40 then return open_single(f, magic) end
    error(string.format("unknown format 0x%08X", magic), 0)
end

local function load_pick(f, opened, appid)
    local record = opened.records[appid]
    if not record then return nil end
    f:seek("set", record[1])
    local app = {}
    walk(read(f, record[2]), opened.skip + 1, opened.numbers, WANTED, app, 0)

    local common = app.appinfo and app.appinfo.common
    local compat = common and common.steam_deck_compatibility
    if not compat then return nil end
    local tool = compat.configuration and compat.configuration.recommended_runtime
    return {
        tool = type(tool) == "string" and tool ~= "" and tool or nil,
        category = tonumber(compat.category) or 0,
        tested = tonumber(compat.test_timestamp),
    }
end

-- What we know about each records file, until Steam writes it again.
local files = {}

--- Valve's compatibility record for a game.
---
--- @param steam string Steam's folder
--- @param appid number
--- @param stamp function path -> a value that changes when the file does, nil when there is no file
--- @return table|nil pick { tool = string|nil, category = number, tested = number|nil }
--- @return string|nil err why nothing could be read; nil when Steam just has no record
--- @return string source "kept", "record" (one record read) or "file" (file listed first)
function M.valve_pick(steam, appid, stamp)
    local path, id = find_file(steam, appid, stamp)
    if not path then return nil, "app records not found", "file" end

    local known = files[path]
    if known and known.id ~= id then known = nil end
    if known and known.picks[appid] ~= nil then
        return known.picks[appid] or nil, nil, "kept"
    end

    local f = io.open(path, "rb")
    if not f then return nil, "app records not readable", "file" end
    local source = known and "record" or "file"
    local ok, pick = pcall(function()
        if not known then
            known = open_file(f)
            known.id, known.picks = id, {}
        end
        return load_pick(f, known, appid)
    end)
    f:close()
    -- Steam may be halfway through writing the file. Forget it and try next time.
    if not ok then
        files[path] = nil
        return nil, tostring(pick), source
    end
    known.picks[appid] = pick or false
    files[path] = known
    return pick, nil, source
end

return M
