--- Looks games up in data/summary.json without decoding all of it. The file stays
--- one string in memory; only the row asked for becomes a table.

local json       = require("json")
local millennium = require("millennium")

local github     = require("github")

local M = {}
local data

--- The row format we know. data/build_summary.py raises it when a row changes shape.
local FORMAT = 3
local OTHER_FORMAT = "report data has an unknown format"

--- One game, to the letter as data/build_summary.py writes it.
local ROW = '^"%d+":%["[?xdgenm]","[ge]*",%d+,%[' .. ("%d+,"):rep(10) .. "%d+%],%[" .. ("%d+,"):rep(5) .. "%d+%]%]"

--- Date of the newest report, once a game has been looked up.
M.through = nil
--- "GitHub" or "package".
M.source = nil

--- @return string|nil through date of the newest report
--- @return string|integer err why the data can't be used, or where the games start
local function read_head(content)
    local _, games = (content or ""):find('"games":{', 1, true)
    if not games then return nil, "report data not readable" end
    local head = content:sub(1, games)
    if tonumber(head:match('"v":(%d+)')) ~= FORMAT then return nil, OTHER_FORMAT end
    local through = head:match('"through":"(%d%d%d%d%-%d%d%-%d%d)"')
    if not through then return nil, "report data has no date" end
    return through, games + 1
end

--- Goes over every byte of a file from outside: it may be cut off, damaged or something else.
--- @return string|nil through date of the newest report
--- @return string|nil err why the data can't be used
local function check(content)
    local through, at = read_head(content)
    if not through then return nil, at end
    repeat
        local _, stop = content:find(ROW, at)
        if not stop then return nil, "report data is damaged" end
        at = stop + 2
    until content:sub(stop + 1, stop + 1) ~= ","
    if not content:find("^}}%s*$", at - 1) then return nil, "report data is damaged" end
    return through
end

--- Takes GitHub's copy, unless the package holds newer reports, as after a plugin update.
--- On the same date the copy wins: a correction to the data reaches GitHub first.
--- @param copy string|nil
--- @param through string|nil the copy's date, nil when it can't be used
--- @return string|nil err why there is no data at all
local function choose(copy, through)
    local ok, packed = pcall(millennium.assets.read, "data/summary.json")
    local packed_through, err = read_head(ok and packed)
    if through and through >= (packed_through or "") then
        data, M.through, M.source = copy, through, "GitHub"
    elseif packed_through then
        data, M.through, M.source = packed, packed_through, "package"
    else
        return err
    end
end

local function load()
    local copy = github.copy()
    local through = copy and check(copy)
    if copy and not through then github.ask_again() end
    return choose(copy, through)
end

--- @return table|nil row as data/build_summary.py writes it, nil when the game has too few reports
--- @return string|nil err why the data could not be read
function M.game(appid)
    if not data then
        local err = load()
        if err then return nil, err end
    end
    local start = data:find('"' .. appid .. '":[', 1, true)
    if not start then return nil end
    start = data:find("[", start, true)
    -- A row ends with its last list, so with the first "]]".
    local stop = data:find("]]", start, true)
    if not stop then return nil, "report data ends early" end
    local ok, row = pcall(json.decode, data:sub(start, stop + 1))
    if not ok or type(row) ~= "table" then return nil, "report row not readable" end
    return row
end

--- Takes in what GitHub answered. Whatever is wrong with it, the data in use stays.
--- @param content string
--- @param problem string why there is no content, empty when there is
--- @return string result what came of it, for the log
function M.update(content, problem, now)
    local through, err
    if problem == "" then through, err = check(content) else err = problem end
    if through then
        -- With a full disk it still serves until Steam closes.
        choose(content, through)
        local keep_err = github.keep(content)
        err = keep_err and "not kept, " .. keep_err
    end
    local result = not err and "saved"
        -- For a later version of the plugin. It won't be another one tomorrow.
        or err == OTHER_FORMAT and "not used: " .. err
        or "failed: " .. err
    github.done(now, result)
    return result
end

return M
