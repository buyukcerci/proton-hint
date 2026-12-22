--- Looks games up in data/summary.json without decoding all of it. The file stays
--- one string in memory; only the row asked for becomes a table.

local json       = require("json")
local millennium = require("millennium")

local M = {}
local data

--- @return table|nil row as data/build_summary.py writes it
function M.game(appid)
    if not data then
        local ok, content = pcall(millennium.assets.read, "data/summary.json")
        data = ok and type(content) == "string" and content or ""
    end
    local start = data:find('"' .. appid .. '":[', 1, true)
    if not start then return nil end
    start = data:find("[", start, true)
    -- A row ends with its last list, so with the first "]]".
    local stop = data:find("]]", start, true)
    if not stop then return nil end
    local ok, row = pcall(json.decode, data:sub(start, stop + 1))
    return ok and type(row) == "table" and row or nil
end

return M
