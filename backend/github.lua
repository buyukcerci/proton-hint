--- The copy of data/summary.json that came from GitHub: where it is kept, and when to ask for
--- the next one. The download itself is in frontend/update.ts. Millennium holds back every
--- plugin's calls while one backend is answering, so nothing here may wait for the network.

local fs = require("fs")

local M = {}

local DAY = 24 * 60 * 60
local WEEK = 7 * DAY
local COPY, NOTE = "summary.json", "last-asked"
local WAITING = "waiting for the answer"

--- When GitHub was last asked, what came of it, and how long to leave it alone after that.
local asked, result, wait

--- Losing this folder costs one download, so it is with the caches.
local function folder()
    local cache = os.getenv("XDG_CACHE_HOME") or ""
    if cache:sub(1, 1) ~= "/" then
        local home = os.getenv("HOME") or ""
        if home:sub(1, 1) ~= "/" then return nil end
        cache = home .. "/.cache"
    end
    return cache .. "/proton-hint/"
end

local function read(name)
    local f = folder() and io.open(folder() .. name, "rb")
    if not f then return nil end
    local text = f:read("*a")
    f:close()
    return text
end

--- @return string|nil err
local function write(name, text)
    if not folder() then return "no home folder" end
    fs.create_directories(folder())
    local path = folder() .. name
    local f, err = io.open(path .. ".new", "wb")
    if not f then return err end
    local written, write_err = f:write(text)
    local closed, close_err = f:close()
    err = not written and write_err or not closed and close_err or nil
    if not err then
        -- Takes the old file's place in one step, so a crash leaves the old one or the new one.
        local moved, move_err = os.rename(path .. ".new", path)
        if moved then return nil end
        err = move_err
    end
    os.remove(path .. ".new")
    return err
end

--- @return string|nil content the last copy, not checked
function M.copy() return read(COPY) end

--- @return string|nil err why the copy could not be kept
function M.keep(content) return write(COPY, content) end

local function remember(time, what)
    asked, result, wait = time, what, (what:find("^failed") or what == WAITING) and DAY or WEEK
end

local function recall()
    if asked then return end
    local time, what = (read(NOTE) or ""):match("^(%d+) (%l.*)$")
    remember(tonumber(time) or 0, what or "never")
end

--- Whether it is time to ask GitHub again. Says so once: whoever hears it does the asking.
function M.due(now)
    recall()
    -- A time still to come was written by a clock that ran ahead.
    if asked <= now and now - asked < wait then return false end
    -- Until M.done is called. If that never happens, the next try is tomorrow.
    remember(now, WAITING)
    return true
end

--- @param what string "saved", "not used: why" or "failed: why". After a failure the next try comes sooner.
function M.done(now, what)
    remember(now, what)
    write(NOTE, ("%d %s"):format(now, what))
end

--- The copy is no use, so don't wait a week for the next one.
function M.ask_again()
    remember(0, "never")
end

--- For test builds.
function M.status()
    recall()
    return asked == 0 and "GitHub not asked yet" or ("GitHub asked %s, %s"):format(os.date("%Y-%m-%d %H:%M", asked), result)
end

return M
