-- Run from the repository root: luajit tests/lua/run.lua
package.path = "backend/?.lua;" .. package.path
local appinfo = require("appinfo")
local gpu = require("gpu")

local tmp = os.tmpname()
os.remove(tmp)
os.execute("mkdir -p " .. tmp .. "/appcache")

local failed, count = 0, 0
local function eq(name, got, want)
    count = count + 1
    if got ~= want then
        failed = failed + 1
        print(("FAIL %s: got %s, want %s"):format(name, tostring(got), tostring(want)))
    end
end

local function le(n, bytes)
    local out = {}
    for i = 1, bytes do
        out[i] = string.char(n % 256)
        n = math.floor(n / 256)
    end
    return table.concat(out)
end

--- Encodes { {key, value}, ... } the way Steam does. `key` writes a key's name.
local function kv(fields, key)
    local out = {}
    for _, field in ipairs(fields) do
        local k, v = field[1], field[2]
        if type(v) == "table" then
            out[#out + 1] = "\0" .. key(k) .. kv(v, key)
        elseif type(v) == "number" then
            out[#out + 1] = "\2" .. key(k) .. le(v % 4294967296, 4)
        else
            out[#out + 1] = "\1" .. key(k) .. v .. "\0"
        end
    end
    return table.concat(out) .. "\8"
end

local function app(id, tool, category, tested)
    return { { "appinfo", {
        { "appid", id },
        { "common", {
            { "name", "A game" },
            { "Steam_Deck_Compatibility", {
                { "category", category },
                { "test_timestamp", tested },
                { "configuration", tool and { { "recommended_runtime", tool } } or {} },
            } },
        } },
    } } }
end

local EMPTY = {}
local STABLE = { "aliases", "proton-9,proton-9.0-1RC,proton-stable,proton-next" }
local MANIFESTS = { 891390, { { "appinfo", {
    { "appid", 891390 },
    { "extended", {
        -- The aliases as in Valve's record, shortened. The ARM Proton shares one with proton_11.
        { "compat_tools", {
            { "proton_63", { { "appid", 1580130 }, { "aliases", "proton-6.3-8" } } },
            { "proton_10", { { "appid", 3658110 }, { "aliases", "proton-10.0-3,proton-stable-old" } } },
            { "proton_11", { { "appid", 4628710 }, { "tool", "not a game" }, STABLE } },
            { "proton_11_arm", { { "appid", 4628740 }, { "aliases", "proton-stable-arm64,proton-stable" } } },
            { "proton_experimental", { { "appid", 1493710 }, { "aliases", "proton-experimental" } } },
        } },
        { "app_mappings", {
            { "367520", { { "appid", 367520 }, { "tool", "proton-stable" }, { "comment", "x" } } },
            { "1091500", { { "appid", 1091500 }, { "tool", "proton_9" } } },
        } },
    } },
} } } }
local GAMES = {
    { 10, { { "appinfo", { { "appid", 10 }, { "common", { { "name", "No record" } } } } } } },
    { 1091500, app(1091500, "proton_experimental", 2, 1796083200) },
    { 413150, app(413150, "native", "3", "1650000000") },
    { 271590, app(271590, nil, 1, 1650000000) },
    -- As in Steam's public record of IRON NEST: Heavy Turret Simulator
    { 2950790, app(2950790, "proton-11.0-2RC", 3, 1792095851) },
    { 20, EMPTY },
    MANIFESTS,
}

local function string_table()
    local list, index = {}, {}
    return function(name)
        if not index[name] then
            index[name] = #list
            list[#list + 1] = name
        end
        return le(index[name], 4)
    end, function() return table.concat(list, "\0") .. "\0", #list end
end

local writes = 0
local function write(path, data)
    local f = assert(io.open(tmp .. "/appcache/" .. path, "wb"))
    f:write(data)
    f:close()
    writes = writes + 1
end

local function single(magic)
    local key, strings = function(name) return name .. "\0" end, nil
    if magic == 0x07564429 then key, strings = string_table() end
    local records = {}
    for _, game in ipairs(GAMES) do
        local body = ("m"):rep(60) .. kv(game[2], key)
        records[#records + 1] = le(game[1], 4) .. le(#body, 4) .. body
    end
    local body = table.concat(records) .. le(0, 4)
    if not strings then return le(magic, 4) .. le(1, 4) .. body end
    local list, n = strings()
    return le(magic, 4) .. le(1, 4) .. le(16 + #body, 8) .. body .. le(n, 4) .. list
end

local function shard(games)
    local key, strings = string_table()
    local index, data = {}, ""
    for _, game in ipairs(games) do
        local body = ("h"):rep(20) .. kv(game[2], key)
        local extra = ("x"):rep(40 + game[1] % 7)
        index[#index + 1] = le(game[1], 4) .. le(#data, 4) .. le(#body, 4) .. le(#extra, 4) .. extra
        data = data .. body
    end
    index = table.concat(index)
    local list, n = strings()
    return table.concat({ le(0x0756442A, 4), le(1, 4), le(appinfo.shard_of(games[1][1]), 4), le(256, 4), le(#games, 4), le(#index, 4),
        le(n, 4), le(#list, 4), le(#data, 4), le(0, 4), le(0, 4), index, list, data })
end

-- Stands in for the file's time and size. Every write counts as a change.
local times = {}
local disk = {
    stamp = function(path)
        local f = io.open(path, "rb")
        if not f then return nil end
        f:close()
        return writes, times[path:match("/appcache/(.*)")] or 0
    end,
    is_folder = function(path)
        local ok = os.execute("test -d '" .. path .. "'")
        return ok == 0 or ok == true -- depends on how LuaJIT was built
    end,
}
local function valve_pick(appid) return appinfo.valve_pick(tmp, appid, disk) end
local function listed(appid) return appinfo.listed_tool(tmp, appid, disk) end

local function check(layout)
    local pick = valve_pick(1091500)
    eq(layout .. " tool", pick and pick.tool, "proton_experimental")
    eq(layout .. " category", pick and pick.category, 2)
    eq(layout .. " tested", pick and pick.tested, 1796083200)
    pick = valve_pick(413150)
    eq(layout .. " numbers stored as text", pick and pick.category, 3)
    eq(layout .. " native", pick and pick.tool, "native")
    pick = valve_pick(271590)
    eq(layout .. " unsupported game has no tool", pick and pick.tool, nil)
    eq(layout .. " unsupported category", pick and pick.category, 1)
    local none, err = valve_pick(10)
    eq(layout .. " no compatibility record", none, nil)
    eq(layout .. " no compatibility record is no error", err, nil)
    eq(layout .. " release candidate", valve_pick(2950790).tool, "proton-11.0-2RC")
    none, err = valve_pick(999)
    eq(layout .. " unknown app", none, nil)
    eq(layout .. " unknown app is no error", err, nil)
    none, err = valve_pick(20)
    eq(layout .. " empty record", none, nil)
    eq(layout .. " empty record is no error", err, nil)
    eq(layout .. " tied to a tool", listed(367520), "proton-stable")
    eq(layout .. " tied to a tool, with a test result too", listed(1091500), "proton_9")
    none, err = listed(413150)
    eq(layout .. " not in the list", none, nil)
    eq(layout .. " Proton Stable today", select(3, listed(413150)), "proton_11")
    eq(layout .. " not in the list is no error", err, nil)
    local again, _, source = valve_pick(1091500)
    eq(layout .. " second look needs no file", source, "kept")
    eq(layout .. " second look gives the same", again and again.tool, "proton_experimental")
end

write("appinfo.vdf", single(0x07564428))
check("v40")
write("appinfo.vdf", single(0x07564429))
check("v41")

local _, _, source = valve_pick(1091500)
eq("kept while the file stays the same", source, "kept")
write("appinfo.vdf", single(0x07564429))
_, _, source = valve_pick(1091500)
eq("read again after Steam writes the file", source, "file")
listed(367520)
_, _, source = valve_pick(999999)
eq("another game reads no list again", source, "record")

-- A file Steam is still writing must not take the plugin down.
local whole = single(0x07564429)
write("appinfo.vdf", whole:sub(1, #whole - 30))
local none, err = valve_pick(1091500)
eq("truncated file gives no pick", none, nil)
eq("truncated file says why", err, "string table ends early")
write("appinfo.vdf", le(0x07564499, 4) .. "later format")
none, err = valve_pick(1091500)
eq("later format says why", err, "unknown format 0x07564499")


-- A damaged size must not make Lua set aside gigabytes.
write("appinfo.vdf", le(0x07564428, 4) .. le(1, 4) .. le(1091500, 4) .. le(4000000000, 4) .. ("m"):rep(100) .. le(0, 4))
collectgarbage()
none, err = valve_pick(1091500)
eq("damaged size says why", err, "file ends early")
eq("damaged size costs no memory", collectgarbage("count") < 100000, true)
-- The walk over the list stops at the size above, so aim one at the record itself too.
local data = shard({ GAMES[2] })
write("appinfo.vdf", data:sub(1, 44 + 8) .. le(3000000000, 4) .. data:sub(44 + 13))
collectgarbage()
none, err = valve_pick(1091500)
eq("damaged record size says why", err, "file ends early")
eq("damaged record size costs no memory", collectgarbage("count") < 100000, true)

os.remove(tmp .. "/appcache/appinfo.vdf")
none, err = valve_pick(1091500)
eq("no records at all says why", err, "app records not found")

os.execute("mkdir -p " .. tmp .. "/appcache/appinfo")
local function shard_name(appid) return ("appinfo/appinfo_%02x.vdf"):format(appinfo.shard_of(appid)) end
local function write_shards(games)
    for _, game in ipairs(games) do
        local same = {}
        for _, other in ipairs(games) do
            if appinfo.shard_of(other[1]) == appinfo.shard_of(game[1]) then same[#same + 1] = other end
        end
        write(shard_name(game[1]), shard(same))
    end
end
write_shards(GAMES)
check("shards")

-- An older client leaves the pieces behind and writes the single file again.
local GAME = GAMES[2][1]
local newer = { { GAME, app(GAME, "proton-stable", 3, 1796083200) } }
local kept_games = GAMES
GAMES = newer
write("appinfo.vdf", single(0x07564429))
GAMES = kept_games
times["appinfo.vdf"], times[shard_name(GAME)] = 200, 100
eq("the newer single file wins", valve_pick(GAME).tool, "proton-stable")
times[shard_name(GAME)] = 300
eq("the newer piece wins", valve_pick(GAME).tool, "proton_experimental")
times[shard_name(GAME)] = 200
eq("the piece wins when both are as old", valve_pick(GAME).tool, "proton_experimental")
os.remove(tmp .. "/appcache/appinfo.vdf")

-- Same second, same size: only the header tells the two apart.
local frozen = { stamp = function(path) return disk.stamp(path) and "same" end, is_folder = disk.is_folder }
local function in_the_same_second(category)
    -- Steam's own header has a checksum of the index. The test's index holds none, so the 40th byte stands in.
    local text = shard({ { GAME, app(GAME, "proton_9", category, 1796083200) } })
    write(shard_name(GAME), text:sub(1, 36) .. le(category, 4) .. text:sub(41))
    return appinfo.valve_pick(tmp, GAME, frozen).category
end
eq("first of two writes in one second", in_the_same_second(2), 2)
eq("second of two writes in one second", in_the_same_second(3), 3)

-- Steam overwriting a piece: the new file up to some byte, the old one after it. One game
-- changed and the order is another, so a record can look whole and be too short or too long,
-- and an index can lose an app. A wrong or missing pick without an error would stay on screen.
local neighbours = {}
for id = 1, 2000000 do
    if #neighbours == 6 then break end
    if appinfo.shard_of(id) == appinfo.shard_of(GAME) then neighbours[#neighbours + 1] = id end
end
local TOOLS = { "proton-stable", "proton_9", "native", "proton-10.0-3", "proton_experimental", "proton-11.0-2RC" }
local before, after = {}, {}
for i, id in ipairs(neighbours) do
    before[i] = { id, app(id, TOOLS[i], i % 3 + 1, 1700000000 + i) }
    after[#neighbours + 1 - i] = before[i]
end
after[2] = { after[2][1], app(after[2][1], "proton-9.0-4", 3, 1796083200) }
local old_file, new_file, silent = shard(before), shard(after), 0
for cut = 0, #new_file do
    write(shard_name(GAME), new_file:sub(1, cut) .. old_file:sub(cut + 1))
    for i, id in ipairs(neighbours) do
        local pick, why = valve_pick(id)
        local right = pick and (pick.tool == TOOLS[i] and pick.category == i % 3 + 1
            or id == after[2][1] and pick.tool == "proton-9.0-4" and pick.category == 3)
        if not why and not right then silent = silent + 1 end
    end
end
eq("half-written pieces give no wrong pick in silence", silent, 0)

-- Values computed separately with Python's integers.
local SHARDS = { [10] = 144, [730] = 46, [1091500] = 108, [413150] = 50, [2483190] = 60, [4294967295] = 57 }
for id, want in pairs(SHARDS) do eq("shard of " .. id, appinfo.shard_of(id), want) end

local AMD, NVIDIA, INTEL = "0x1002", "0x10DE", "0x8086"
--- Lays out /sys/class/drm: { vendor, slot, connector = status }.
local function computer(...)
    os.execute("rm -rf " .. tmp .. "/drm")
    local names = {}
    for n, card in ipairs({ ... }) do
        local folder = tmp .. "/drm/card" .. n - 1
        local function put(path, text)
            os.execute("mkdir -p " .. path:match("(.*)/"))
            local f = assert(io.open(path, "w"))
            f:write(text, "\n")
            f:close()
        end
        put(folder .. "/device/vendor", card[1])
        put(folder .. "/device/uevent", "DRIVER=x\nPCI_SLOT_NAME=" .. (card[2] or "0000:03:00.0"))
        names[#names + 1] = "card" .. n - 1
        for connector, status in pairs(card.screens or {}) do
            put(folder .. "-" .. connector .. "/status", status)
            names[#names + 1] = "card" .. n - 1 .. "-" .. connector
        end
    end
    names[#names + 1] = "renderD128"
    return gpu.brand(function() return names end, tmp .. "/drm")
end
local BUILT_IN = "0000:00:02.0"
eq("no card", computer(), nil)
eq("amd", computer({ AMD }), "amd")
eq("built-in intel beside amd", computer({ INTEL, BUILT_IN }, { AMD }), "amd")
eq("built-in intel beside nvidia in a laptop", computer({ INTEL, BUILT_IN, screens = { ["eDP-1"] = "connected" } }, { NVIDIA }), "nvidia")
eq("built-in intel alone", computer({ INTEL, BUILT_IN }), nil)
eq("intel card alone", computer({ INTEL }), nil)
eq("amd beside nvidia, no screens", computer({ AMD }, { NVIDIA }), nil)
eq("amd beside nvidia, screen on nvidia", computer(
    { AMD, screens = { ["HDMI-A-1"] = "disconnected" } },
    { NVIDIA, screens = { ["DP-1"] = "disconnected", ["DP-2"] = "connected" } }), "nvidia")
eq("amd beside nvidia, screens on both", computer(
    { AMD, screens = { ["HDMI-A-1"] = "connected" } }, { NVIDIA, screens = { ["DP-1"] = "connected" } }), nil)
eq("amd beside nvidia in a laptop", computer(
    { AMD, screens = { ["eDP-1"] = "connected" } }, { NVIDIA, screens = { ["HDMI-A-1"] = "disconnected" } }), nil)
eq("amd beside an intel card with the screen", computer(
    { AMD, screens = { ["DP-1"] = "disconnected" } }, { INTEL, screens = { ["DP-1"] = "connected" } }), nil)

-- Without a home folder there is no copy from GitHub, so all of this is about the package. The copy is in update.lua.
os.getenv = function() return nil end
package.preload.fs = function()
    return {
        is_file = function(path) return disk.stamp(path) ~= nil end,
        is_directory = disk.is_folder,
        last_write_time = function(path) return select(2, disk.stamp(path)) end,
        file_size = function() return disk.size or writes end,
        list = function() return { { name = "card0" }, { name = "version" } } end,
    }
end
-- Rows are cut out of the real data file as text, so check every one of them.
package.preload.millennium = function()
    return { assets = { read = function(path)
        local f = assert(io.open(path, "rb"))
        local content = f:read("*a")
        f:close()
        return content
    end } }
end
package.preload.json = function() return { decode = function(text) return { text = text } end } end
local reports = require("reports")
local real_read = require("millennium").assets.read
require("millennium").assets.read = function() return nil end
local missing, why = reports.game(1091500)
eq("no data file gives no row", missing, nil)
eq("no data file says why", why, "report data not readable")
require("millennium").assets.read = function() return '{"v":4,"through":"2026-11-02","games":{"1091500":["d","",365,[],[]]}}' end
missing, why = reports.game(1091500)
eq("a later format gives no row", missing, nil)
eq("a later format says why", why, "report data has an unknown format")
require("millennium").assets.read = real_read
local f = assert(io.open("data/summary.json", "rb"))
local rows, bad = 0, 0
for id in f:read("*a"):gmatch('"(%d+)":%[') do
    rows = rows + 1
    local row = reports.game(tonumber(id))
    if not row or not row.text:match('^%["[?xdgenm]","%l*",%d+,%[[%d,]+%],%[[%d,]+%]%]$') then bad = bad + 1 end
end
f:close()
eq("every row can be cut out", bad, 0)
eq("there are rows", rows > 1000, true)
local nothing, no_error = reports.game(1)
eq("a game without reports", nothing, nil)
eq("a game without reports is no error", no_error, nil)
eq("date of the data", (reports.through or ""):match("^%d%d%d%d%-%d%d%-%d%d$") ~= nil, true)

-- What the frontend calls, with stand-ins for Millennium's modules.
local logged, sent = {}, nil
package.preload.utils = function() return { time_micro = function() return os.clock() * 1000000 end } end
package.preload.logger = function() return { info = function(_, text) logged[#logged + 1] = text end } end
require("json").encode = function(value) sent = value return "sent" end
require("millennium").steam_path = function() return tmp end
require("rpc_functions")

local function ask(appid)
    sent = nil
    return get_game(appid)
end
for _, layout in ipairs({ "v40", "v41", "pieces" }) do
    os.execute("rm -rf " .. tmp .. "/appcache/*")
    if layout == "pieces" then
        os.execute("mkdir -p " .. tmp .. "/appcache/appinfo")
        write_shards(GAMES)
    else
        write("appinfo.vdf", single(layout == "v40" and 0x07564428 or 0x07564429))
    end
    ask(1091500)
    eq("answer, " .. layout, sent.valve and sent.valve.tool, "proton_experimental")
    eq("answer from Valve's list, " .. layout, sent.listed, "proton_9")
    eq("answer has today's Stable, " .. layout, sent.stable, "proton_11")
    eq("answer has the reports, " .. layout, sent.community ~= nil, true)
    eq("answer has the date, " .. layout, sent.through, reports.through)
    eq("time for GitHub is said once, " .. layout, sent.askGitHub, layout == "v40")
    eq("answer has no errors, " .. layout, sent.valveError or sent.reportsError, nil)
    ask(999999937)
    eq("unknown game, " .. layout, sent.valve or sent.listed or sent.community or sent.valveError or sent.reportsError, nil)
end

-- Valve's list half written, then whole in the same second and with the same header: the
-- frontend must hear about the first and get the list on its next look.
local list_file = shard({ MANIFESTS })
local real_stamp = disk.stamp
disk.stamp = function(path) if real_stamp(path) then return "same", 1 end end
disk.size = 1
write(shard_name(MANIFESTS[1]), list_file:sub(1, -20) .. ("\0"):rep(19))
ask(1091500)
eq("unreadable list is reported", type(sent.valveError), "string")
eq("unreadable list gives no tool", sent.listed, nil)
eq("unreadable list gives no Stable", sent.stable, nil)
eq("unreadable list leaves the game's own pick", sent.valve and sent.valve.tool, "proton_experimental")
write(shard_name(MANIFESTS[1]), list_file)
ask(1091500)
eq("the list is read on the next look", sent.listed, "proton_9")
eq("and the error is gone", sent.valveError, nil)
-- A record where no Proton is marked as Stable is no error, only an answer less.
STABLE[2] = "proton-9,proton-next"
write(shard_name(MANIFESTS[1]), shard({ MANIFESTS }) .. " ")
disk.size = 2
ask(1091500)
eq("no Stable in the record", sent.stable, nil)
eq("no Stable in the record is no error", sent.valveError, nil)
eq("the list is there without it", sent.listed, "proton_9")
disk.stamp, disk.size = real_stamp, nil

os.execute("rm -rf " .. tmp .. "/appcache/*")
ask(1091500)
eq("answer without Steam's records", sent.valveError, "app records not found")
eq("answer without Steam's records still has the reports", sent.community ~= nil, true)
eq("log names the trouble", logged[#logged]:find("app records not found", 1, true) ~= nil, true)
for _, bad in ipairs({ 0, -5, 1.5, "x" }) do
    eq("no lookup for " .. bad, ask(bad), "{}")
    eq("nothing sent for " .. bad, sent, nil)
end

eq("an answer from GitHub that failed", save_reports("", "TypeError: Failed to fetch"), "failed: TypeError: Failed to fetch")
eq("is in the log", logged[#logged]:find("Failed to fetch", 1, true) ~= nil, true)
ask(1091500)
eq("and changes nothing", sent.community ~= nil and not sent.reportsError and not sent.askGitHub, true)

os.execute("rm -r '" .. tmp .. "'")
print(("%d checks, %d failed"):format(count, failed))
os.exit(failed == 0 and 0 or 1)
