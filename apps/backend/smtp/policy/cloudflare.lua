-- Deliver through Cloudflare Email Service over HTTPS (POST .../send_raw).
-- KumoMTA keeps doing the queueing, retries, scheduling and logging; only the
-- last hop changes, so no outbound SMTP port is used.
local kumo = require 'kumo'

local cloudflare = {}

cloudflare.CONSTRUCTOR = 'make.cloudflare_email'

local function recipients_of(message)
  local ok, list = pcall(function()
    return message:recipient_list()
  end)
  if not ok or type(list) ~= 'table' then
    list = { message:recipient() }
  end
  local out = {}
  for _, address in ipairs(list) do
    table.insert(out, tostring(address))
  end
  return out
end

local function contains(list, value)
  if type(list) ~= 'table' then
    return false
  end
  for _, item in ipairs(list) do
    if string.lower(tostring(item)) == string.lower(value) then
      return true
    end
  end
  return false
end

local function describe_errors(body)
  local parts = {}
  if type(body) == 'table' and type(body.errors) == 'table' then
    for _, err in ipairs(body.errors) do
      table.insert(parts, tostring(err.code) .. ' ' .. tostring(err.message))
    end
  end
  return table.concat(parts, '; ')
end

-- Trace headers name the submitting client's IP and this server. Cloudflare
-- delivers the message, so nothing downstream needs them.
local ORIGIN_HEADERS = { 'Received', 'X-KumoRef', 'X-Originating-IP' }

local function deliver(relay, message)
  for _, header in ipairs(ORIGIN_HEADERS) do
    message:remove_all_named_headers(header)
  end
  local recipients = recipients_of(message)
  local client = kumo.http.build_client({})
  local response = client:post(
    relay.apiBase .. '/accounts/' .. relay.username .. '/email/sending/send_raw'
  )
    :header('Authorization', 'Bearer ' .. relay.password)
    :header('Content-Type', 'application/json')
    :header('User-Agent', 'ReloopSmtp/1.0')
    :body(kumo.serde.json_encode({
      from = tostring(message:sender()),
      recipients = recipients,
      mime_message = message:get_data(),
    }))
    :send()

  local status = response:status_code()
  local text = response:text()
  local parsed_ok, body = pcall(kumo.serde.json_parse, text)
  if not parsed_ok then
    body = nil
  end

  if status == 200 and type(body) == 'table' and body.success ~= false then
    local result = type(body.result) == 'table' and body.result or {}
    for _, recipient in ipairs(recipients) do
      if contains(result.permanent_bounces, recipient) then
        kumo.reject(550, '5.1.1 Cloudflare reported a permanent bounce')
      end
      if contains(result.suppressed_recipients, recipient) then
        kumo.reject(550, '5.7.1 Recipient is on the Cloudflare suppression list')
      end
    end
    return '250 2.0.0 Accepted by Cloudflare ' .. tostring(result.message_id or '')
  end

  local detail = 'Cloudflare ' .. tostring(status) .. ' ' .. describe_errors(body)
  -- A malformed or oversized message will never succeed. Everything else
  -- (bad token, plan limits, throttling, outages) can be fixed, so retry.
  if status == 400 or status == 413 or status == 422 then
    kumo.reject(554, '5.6.0 ' .. detail)
  end
  kumo.reject(451, '4.3.0 ' .. detail)
end

-- get_relay: provider id -> relay config; provider_id_of: routing domain -> id
function cloudflare.register(get_relay, provider_id_of)
  kumo.on(cloudflare.CONSTRUCTOR, function(domain, tenant, campaign)
    local connection = {}
    function connection:send(message)
      local provider_id = provider_id_of(message:get_meta('routing_domain'))
      if not provider_id then
        kumo.reject(451, '4.3.5 Cloudflare route lost its provider')
      end
      return deliver(get_relay(provider_id), message)
    end
    return connection
  end)
end

return cloudflare
