local fs         = require("fs")
local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local utils      = require("utils")

local appinfo    = require("appinfo")
local github     = require("github")
local gpu        = require("gpu")
local reports    = require("reports")

local brand

local disk = {
    stamp = function(path)
        if not fs.is_file(path) then return nil end
        local time = fs.last_write_time(path)
        return tostring(time) .. ":" .. tostring(fs.file_size(path)), time
    end,
    is_folder = fs.is_directory,
}

local function names_in(path)
    local names = {}
    for _, entry in ipairs(fs.list(path) or {}) do names[#names + 1] = entry.name end
    return names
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
    local steam = millennium.steam_path()
    local valve, err, source = appinfo.valve_pick(steam, appid, disk)
    local listed, list_err, stable = appinfo.listed_tool(steam, appid, disk)
    local valve_ms = (utils.time_micro() - start) / 1000

    start = utils.time_micro()
    local community, reports_err = reports.game(appid)
    local reports_ms = (utils.time_micro() - start) / 1000

    brand = brand or gpu.brand(names_in) or "none"
    logger:info(("app %d: Valve's record %.1f ms (%s), reports %.1f ms%s"):format(
        appid, valve_ms, source, reports_ms, err and ", " .. err or "")
        .. (list_err and ", Valve's list: " .. list_err or "") .. (reports_err and ", " .. reports_err or ""))
    return json.encode({
        valve = valve,
        valveError = err or list_err,
        listed = listed,
        stable = stable,
        community = community,
        through = community and reports.through or nil,
        reportsError = reports_err,
        gpu = brand,
        timing = ("%.1f ms (%s) + %.1f ms"):format(valve_ms, source, reports_ms),
        -- Asking GitHub is the frontend's job, once the page is drawn. See github.lua.
        askGitHub = github.due(os.time()),
        origin = ("%s's, to %s, %s"):format(reports.source or "?", reports.through or "?", github.status()),
    })
end

---@ffi
--- Takes in GitHub's answer to the weekly question for newer report data.
---@param content string
---@param problem string why there is no content, empty when there is
---@return string
function save_reports(content, problem)
    local start = utils.time_micro()
    local result = reports.update(tostring(content), tostring(problem), os.time())
    logger:info(("report data from GitHub: %s (%.1f ms), using the %s's up to %s"):format(
        result, (utils.time_micro() - start) / 1000, reports.source or "?", reports.through or "?"))
    return result
end
