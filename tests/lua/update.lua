-- The copy of the report data that comes from GitHub. Run from the repository root: luajit tests/lua/update.lua
package.path = "backend/?.lua;" .. package.path

local tmp = os.tmpname()
os.remove(tmp)
local HOME = tmp .. "/home"
local FOLDER = HOME .. "/.cache/proton-hint/"
local DAY = 24 * 60 * 60
local START = 1798113721

local failed, count = 0, 0
local function eq(name, got, want)
    count = count + 1
    if got ~= want then
        failed = failed + 1
        print(("FAIL %s: got %s, want %s"):format(name, tostring(got), tostring(want)))
    end
end

local function read(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    local text = f:read("*a")
    f:close()
    return text
end
local function write(path, text)
    local f = assert(io.open(path, "wb"))
    assert(f:write(text))
    f:close()
end

--- A small file as data/build_summary.py writes it. `good`: how many of game 10's 20 reports are.
local function file(through, good, format)
    local row = '"%d":["d","",365,[20,%d,0,0,0,0,0,0,0,0,1],[0,0,0,0,0,0]]'
    return ('{"source":"ProtonDB","dump":"x","v":%d,"through":"%s","games":{%s,%s}}\n'):format(
        format or 3, through, row:format(10, good), row:format(1091500, 19))
end

local env, packed
os.getenv = function(name) return env[name] end
package.preload.fs = function()
    return { create_directories = function(path) os.execute("mkdir -p '" .. path .. "' 2>/dev/null") end }
end
package.preload.json = function() return { decode = function(text) return { text = text } end } end
package.preload.millennium = function() return { assets = { read = function() return packed end } } end

local reports, github
--- Steam starts again: nothing is left but the files.
local function restart()
    package.loaded.reports, package.loaded.github = nil, nil
    reports, github = require("reports"), require("github")
end
--- A computer that has never seen the plugin.
local function fresh(package_file)
    os.execute("rm -rf '" .. tmp .. "'")
    os.execute("mkdir -p '" .. HOME .. "'")
    env, packed = { HOME = HOME }, package_file
    restart()
end
--- How many good reports game 10 has, by the data in use.
local function good()
    local row, err = reports.game(10)
    return row and tonumber(row.text:match("%[20,(%d+)")) or err
end
local function state() return ("%s %s %s"):format(good(), reports.source, reports.through) end

local OLD, NOVEMBER, FIXED, DECEMBER = file("2026-10-01", 11), file("2026-11-02", 12), file("2026-11-02", 13), file("2026-12-02", 14)

-- The first week.
fresh(NOVEMBER)
eq("starts with the package", state(), "12 package 2026-11-02")
eq("never asked", github.status(), "GitHub not asked yet")
eq("asks at the first game", github.due(START), true)
eq("asks once", github.due(START), false)
eq("no answer yet", github.status():match("waiting for the answer$") ~= nil, true)
eq("asks again the next day when no answer ever came", github.due(START + DAY), true)
eq("nothing is written before an answer", read(FOLDER .. "last-asked"), nil)
eq("the same data is saved", reports.update(NOVEMBER, "", START), "saved")
eq("the copy counts from then on", state(), "12 GitHub 2026-11-02")
eq("the copy is the file, byte for byte", read(FOLDER .. "summary.json"), NOVEMBER)
eq("no half-written file stays", read(FOLDER .. "summary.json.new"), nil)
eq("the day it was asked", github.status():match("^GitHub asked 2026%-12%-%d%d %d%d:%d%d, saved$") ~= nil, true)
eq("not before a week", github.due(START + 7 * DAY - 1), false)
restart()
eq("not before a week, after a restart", github.due(START + 7 * DAY - 1), false)
eq("a week later", github.due(START + 7 * DAY), true)
eq("a week later, once", github.due(START + 7 * DAY + 60), false)

-- Newer data replaces what is on the screen and what is on the disk.
eq("newer data", reports.update(DECEMBER, "", START + 7 * DAY), "saved")
eq("newer data is used at once", state(), "14 GitHub 2026-12-02")
restart()
eq("newer data is used after a restart", state(), "14 GitHub 2026-12-02")

-- Which of the two wins.
packed = file("2027-01-03", 15)
restart()
eq("a newer package wins, as after a plugin update", state(), "15 package 2027-01-03")
eq("older data from GitHub", reports.update(DECEMBER, "", START), "saved")
eq("doesn't replace a newer package", state(), "15 package 2027-01-03")
fresh(NOVEMBER)
reports.update(FIXED, "", START)
eq("a correction under the same date comes through", state(), "13 GitHub 2026-11-02")
reports.update(DECEMBER, "", START)
reports.update(NOVEMBER, "", START)
eq("data taken back on GitHub is taken back here", state(), "12 GitHub 2026-11-02")

-- Answers that are no use. The data in use and the copy on disk stay as they are.
local BAD = {
    { "", "TypeError: Failed to fetch", "failed: TypeError: Failed to fetch", 1 },
    { "", "", "failed: report data not readable", 1 },
    { "<!DOCTYPE html><title>Sign in to the hotel's wifi</title>", "", "failed: report data not readable", 1 },
    { file("2027-01-03", 15, 4), "", "not used: report data has an unknown format", 7 },
    { file("soon", 15), "", "failed: report data has no date", 1 },
    { '{"v":3,"through":"2027-01-03","games":{}}\n', "", "failed: report data is damaged", 1 },
    { (file("2027-01-03", 15):gsub('"d"', '"<script>"')), "", "failed: report data is damaged", 1 },
    { (file("2027-01-03", 15):gsub("%[20,", "[20,20,")), "", "failed: report data is damaged", 1 },
    { file("2027-01-03", 15) .. "{}", "", "failed: report data is damaged", 1 },
    { file("2027-01-03", 15):sub(1, -60) .. ("\0"):rep(59), "", "failed: report data is damaged", 1 },
}
for _, case in ipairs(BAD) do
    local content, problem, want, days = unpack(case)
    fresh(OLD)
    reports.update(NOVEMBER, "", START)
    eq("result, " .. want, reports.update(content, problem, START), want)
    eq("data in use, " .. want, state(), "12 GitHub 2026-11-02")
    eq("copy on disk, " .. want, read(FOLDER .. "summary.json"), NOVEMBER)
    restart()
    eq("no hurry, " .. want, github.due(START + days * DAY - 1), false)
    eq("next try, " .. want, github.due(START + days * DAY), true)
    eq("after a restart, " .. want, state(), "12 GitHub 2026-11-02")
end

-- A download that stops halfway, at every byte. Only the line end at the very end may be missing.
fresh(NOVEMBER)
reports.game(10)
local accepted = 0
for cut = 0, #DECEMBER - 2 do
    if reports.update(DECEMBER:sub(1, cut), "", START) == "saved" then accepted = accepted + 1 end
end
eq("no cut-off download is accepted", accepted, 0)
eq("cut-off downloads leave no copy", read(FOLDER .. "summary.json"), nil)
eq("cut-off downloads leave the package", state(), "12 package 2026-11-02")

-- The copy itself went bad: cut off, emptied by a power cut, or written by a later version.
for name, content in pairs({ short = DECEMBER:sub(1, -20), empty = "", zeros = ("\0"):rep(#DECEMBER), later = file("2027-01-03", 15, 4) }) do
    fresh(NOVEMBER)
    reports.update(DECEMBER, "", START)
    write(FOLDER .. "summary.json", content)
    restart()
    eq("the package stands in for a bad copy, " .. name, state(), "12 package 2026-11-02")
    eq("a bad copy is replaced without waiting, " .. name, github.due(START + 60), true)
end

-- Steam was killed between writing the new file and putting it in place.
fresh(NOVEMBER)
reports.update(DECEMBER, "", START)
write(FOLDER .. "summary.json.new", file("2027-01-03", 15):sub(1, 100))
restart()
eq("a half-written file is not looked at", state(), "14 GitHub 2026-12-02")
eq("and is no obstacle", reports.update(FIXED, "", START), "saved")
eq("and is gone after that", read(FOLDER .. "summary.json.new"), nil)

-- A full disk. /dev/full takes nothing, like one.
fresh(OLD)
reports.update(NOVEMBER, "", START)
os.execute("ln -s /dev/full '" .. FOLDER .. "summary.json.new'")
eq("full disk", reports.update(DECEMBER, "", START), "failed: not kept, No space left on device")
eq("full disk leaves the old copy", read(FOLDER .. "summary.json"), NOVEMBER)
eq("full disk: the new data serves until Steam closes", state(), "14 GitHub 2026-12-02")
eq("full disk: next try tomorrow", github.due(START + DAY), true)
restart()
eq("full disk: the old copy after a restart", state(), "12 GitHub 2026-11-02")

-- A folder that can't be written, or none at all.
fresh(NOVEMBER)
write(HOME .. "/.cache", "a file, not a folder")
eq("no folder", reports.update(DECEMBER, "", START):match("^failed: not kept, ") ~= nil, true)
eq("no folder: the new data serves until Steam closes", state(), "14 GitHub 2026-12-02")
eq("no folder: no second try today", github.due(START + 60), false)
fresh(NOVEMBER)
env = {}
eq("no home", reports.update(DECEMBER, "", START), "failed: not kept, no home folder")
eq("no home: the new data serves until Steam closes", state(), "14 GitHub 2026-12-02")

fresh(NOVEMBER)
env.XDG_CACHE_HOME = tmp .. "/elsewhere"
reports.update(DECEMBER, "", START)
eq("the person's own cache folder", read(tmp .. "/elsewhere/proton-hint/summary.json"), DECEMBER)
env.XDG_CACHE_HOME = "relative"
restart()
eq("a relative cache folder doesn't count", state(), "12 package 2026-11-02")

-- A package without data, which the copy can make up for.
fresh(nil)
eq("no data at all says why", good(), "report data not readable")
reports.update(DECEMBER, "", START)
eq("the copy alone is enough", state(), "14 GitHub 2026-12-02")
restart()
eq("the copy alone is enough after a restart", state(), "14 GitHub 2026-12-02")

-- Clocks and damaged notes.
fresh(NOVEMBER)
github.done(START + 300 * DAY, "saved")
restart()
eq("a clock that ran ahead doesn't stop the updates", github.due(START), true)
write(FOLDER .. "last-asked", "\0\0\0\0")
restart()
eq("a damaged note means asking", github.due(START), true)

-- The real file has to pass, or no update ever arrives.
fresh(NOVEMBER)
local real = assert(read("data/summary.json"))
eq("the data on GitHub is accepted", reports.update(real, "", START), "saved")
eq("the data on GitHub is used", reports.source, "GitHub")

os.execute("rm -rf '" .. tmp .. "'")
print(("%d checks, %d failed"):format(count, failed))
os.exit(failed == 0 and 0 or 1)
