local logger     = require("logger")
local millennium = require("millennium")

require("rpc_functions")

local function on_load()
    logger:info("proton-hint loaded on Millennium " .. millennium.version())
    millennium.ready()
end

return {
    on_load = on_load,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
