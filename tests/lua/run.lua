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

local function app(tool, category, tested)
    return { { "appinfo", {
        { "appid", 1 },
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

local GAMES = {
    { 10, { { "appinfo", { { "common", { { "name", "No record" } } } } } } },
    { 1091500, app("proton_experimental", 2, 1796083200) },
    { 413150, app("native", "3", "1650000000") },
    { 271590, app(nil, 1, 1650000000) },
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
    return table.concat({ le(0x0756442A, 4), le(1, 4), le(0, 4), le(256, 4), le(#games, 4), le(#index, 4),
        le(n, 4), le(#list, 4), le(#data, 4), le(0, 4), le(0, 4), index, list, data })
end

-- Stands in for the file's time and size. Every write counts as a change.
local function stamp(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    f:close()
    return writes
end
local function valve_pick(appid) return appinfo.valve_pick(tmp, appid, stamp) end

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
    none, err = valve_pick(999)
    eq(layout .. " unknown app", none, nil)
    if layout ~= "shards" then eq(layout .. " unknown app is no error", err, nil) end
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

os.execute("mkdir -p " .. tmp .. "/appcache/appinfo")
for _, game in ipairs(GAMES) do
    local id = appinfo.shard_of(game[1])
    local same = {}
    for _, other in ipairs(GAMES) do
        if appinfo.shard_of(other[1]) == id then same[#same + 1] = other end
    end
    write(("appinfo/appinfo_%02x.vdf"):format(id), shard(same))
end
os.remove(tmp .. "/appcache/appinfo.vdf")
check("shards")

-- Values computed separately with Python's integers.
local SHARDS = { [10] = 144, [730] = 46, [1091500] = 108, [413150] = 50, [2483190] = 60, [4294967295] = 57 }
for id, want in pairs(SHARDS) do eq("shard of " .. id, appinfo.shard_of(id), want) end

os.execute("mkdir -p " .. tmp .. "/drm/card0/device " .. tmp .. "/drm/card1/device")
local function card(n, vendor)
    local f = assert(io.open(tmp .. "/drm/card" .. n .. "/device/vendor", "w"))
    f:write(vendor, "\n")
    f:close()
end
eq("no card", gpu.brand(tmp .. "/none"), nil)
card(1, "0x1002")
eq("amd", gpu.brand(tmp .. "/drm"), "amd")
card(0, "0x8086")
eq("intel beside amd", gpu.brand(tmp .. "/drm"), "amd")
card(0, "0x10DE")
eq("amd beside nvidia", gpu.brand(tmp .. "/drm"), nil)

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
require("millennium").assets.read = real_read
local f = assert(io.open("data/summary.json", "rb"))
local rows, bad = 0, 0
for id in f:read("*a"):gmatch('"(%d+)":%[') do
    rows = rows + 1
    local row = reports.game(tonumber(id))
    if not row or not row.text:match('^%["[?xdgenm]","%l*",%[[%d,]+%],%[[%d,]+%]%]$') then bad = bad + 1 end
end
f:close()
eq("every row can be cut out", bad, 0)
eq("there are rows", rows > 1000, true)
local nothing, no_error = reports.game(1)
eq("a game without reports", nothing, nil)
eq("a game without reports is no error", no_error, nil)

os.execute("rm -r '" .. tmp .. "'")
print(("%d checks, %d failed"):format(count, failed))
os.exit(failed == 0 and 0 or 1)
