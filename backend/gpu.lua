--- Finds the brand of the graphics card. Nothing here leaves the computer.

local M = {}

local BRANDS = { ["0x1002"] = "amd", ["0x10de"] = "nvidia", ["0x8086"] = "intel" }
-- Where Intel puts the graphics inside its processors. Its separate cards sit elsewhere.
local INTEL_BUILT_IN = "0000:00:02.0"
-- Screens that are part of a laptop
local BUILT_IN_SCREENS = { "%-eDP%-", "%-LVDS%-", "%-DSI%-" }

local function contents(path)
    local f = io.open(path, "r")
    if not f then return "" end
    local text = f:read("*a") or ""
    f:close()
    return text
end

local function brand_of(folder)
    local brand = BRANDS[contents(folder .. "/device/vendor"):lower():match("%S+")]
    if brand == "intel" then
        local slot = contents(folder .. "/device/uevent"):match("PCI_SLOT_NAME=(%S+)")
        -- Games run on the other card when there is one, and there is no Intel group in the reports.
        if not slot or slot == INTEL_BUILT_IN then return nil end
    end
    return brand
end

--- "amd" or "nvidia". Nil for other brands, and when a computer has cards of two
--- brands and we can't tell which one a game runs on.
---
--- @param list function path -> names in that folder
--- @param root string|nil
function M.brand(list, root)
    root = root or "/sys/class/drm"
    local cards, brands, found = {}, 0, nil
    for card = 0, 9 do
        local brand = brand_of(root .. "/card" .. card)
        cards["card" .. card] = brand
        if brand and brand ~= found then brands, found = brands + 1, brand end
    end

    if brands > 1 then
        -- On a desktop, games run on the card the screen is plugged into. A laptop's own
        -- screen can hang on one card while games run on the other, so it settles nothing.
        found = nil
        for _, name in ipairs(list(root) or {}) do
            local brand = cards[name:match("^(card%d+)%-")]
            if brand and contents(root .. "/" .. name .. "/status"):match("^connected") then
                for _, screen in ipairs(BUILT_IN_SCREENS) do
                    if name:find(screen) then return nil end
                end
                if found and found ~= brand then return nil end
                found = brand
            end
        end
    end
    return found ~= "intel" and found or nil
end

return M
