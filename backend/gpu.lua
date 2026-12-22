--- Finds the brand of the graphics card. Nothing here leaves the computer.

local M = {}

local BRANDS = { ["0x1002"] = "amd", ["0x10de"] = "nvidia" }

--- "amd" or "nvidia". Nil for other brands, and when a computer has both,
--- because we can't tell which one a game runs on.
function M.brand(root)
    root = root or "/sys/class/drm"
    local found
    for card = 0, 9 do
        local f = io.open(root .. "/card" .. card .. "/device/vendor", "r")
        if f then
            local brand = BRANDS[(f:read("*l") or ""):lower()]
            f:close()
            if brand and found and brand ~= found then return nil end
            found = brand or found
        end
    end
    return found
end

return M
