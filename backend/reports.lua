--- Looks games up in data/summary.json without decoding all of it. The file stays
--- one string in memory; only the row asked for becomes a table.

local json       = require("json")
local millennium = require("millennium")

local M = {}
local data

--- The row format we know. data/build_summary.py raises it when a row changes shape.
local FORMAT = 2

--- Date of the newest report, once a game has been looked up.
M.through = nil

--- @return table|nil row as data/build_summary.py writes it, nil when the game has too few reports
--- @return string|nil err why the data could not be read
function M.game(appid)
    if not data then
        local ok, content = pcall(millennium.assets.read, "data/summary.json")
        if not ok or type(content) ~= "string" or not content:find('"games":{', 1, true) then
            return nil, "report data not readable"
        end
        local head = content:sub(1, content:find('"games":{', 1, true))
        if tonumber(head:match('"v":(%d+)')) ~= FORMAT then return nil, "report data has an unknown format" end
        M.through = head:match('"through":"([%d-]+)"')
        data = content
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

return M
