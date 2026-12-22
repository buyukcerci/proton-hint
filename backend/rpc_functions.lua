local fs         = require("fs")
local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local utils      = require("utils")

local appinfo    = require("appinfo")
local gpu        = require("gpu")
local reports    = require("reports")

local brand

local function stamp(path)
    if not fs.is_file(path) then return nil end
    return tostring(fs.last_write_time(path)) .. ":" .. tostring(fs.file_size(path))
end

---@ffi
--- Everything the play bar needs to know about one game, as JSON. Called only for
--- the game whose page is open. Millennium parses the JSON on the way, so the
--- frontend receives an object.
---@param appid number
---@return string
function get_game(appid)
    appid = tonumber(appid)
    if not appid or appid <= 0 or appid % 1 ~= 0 then return "{}" end

    local start = utils.time_micro()
    local valve, err, source = appinfo.valve_pick(millennium.steam_path(), appid, stamp)
    local valve_ms = (utils.time_micro() - start) / 1000

    start = utils.time_micro()
    local community, reports_err = reports.game(appid)
    local reports_ms = (utils.time_micro() - start) / 1000

    brand = brand or gpu.brand() or "none"
    logger:info(("app %d: Valve's record %.1f ms (%s), reports %.1f ms%s"):format(
        appid, valve_ms, source, reports_ms, err and ", " .. err or "") .. (reports_err and ", " .. reports_err or ""))
    return json.encode({
        valve = valve,
        valveError = err,
        community = community,
        reportsError = reports_err,
        gpu = brand,
        timing = ("%.1f ms (%s) + %.1f ms"):format(valve_ms, source, reports_ms),
    })
end
