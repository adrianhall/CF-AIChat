data "dotenv" "config" {
  filename = "${path.module}/../.env"
}

locals {
  env         = data.dotenv.config.env
  account_id  = lookup(local.env, "CLOUDFLARE_ACCOUNT_ID", "")
  prefix      = lookup(local.env, "RESOURCE_PREFIX", "aichat")
  tag         = lookup(local.env, "RESOURCE_TAG", "aichat")
  team_domain = lookup(local.env, "CLOUDFLARE_TEAM_DOMAIN", "")
  workers_dev = lookup(local.env, "WORKERS_DEV_SUBDOMAIN", "")
  idp_id      = lookup(local.env, "CLOUDFLARE_ACCESS_IDP_ID", "")
}

resource "cloudflare_worker" "aichat" {
  account_id = local.account_id
  name       = local.prefix
  logpush    = false
  tags       = [local.tag]

  observability = {
    enabled = true
  }
}

resource "cloudflare_d1_database" "aichat" {
  account_id = local.account_id
  name       = "${local.prefix}-db"

  read_replication = {
    mode = "disabled"
  }
}

resource "cloudflare_ai_gateway" "aichat" {
  account_id                 = local.account_id
  id                         = "${local.prefix}-aigw"
  authentication             = true
  cache_invalidate_on_update = true
  cache_ttl                  = 0
  collect_logs               = true
  rate_limiting_interval     = 0
  rate_limiting_limit        = 0
  logpush                    = false
}

# ── Zero Trust Access (OTP authentication) ─────────────────────

resource "cloudflare_zero_trust_access_policy" "allow_authenticated" {
  account_id = local.account_id
  name       = "Allow authenticated users"
  decision   = "allow"

  include = [{
    everyone = {}
  }]
}

resource "cloudflare_zero_trust_access_application" "aichat" {
  account_id  = local.account_id
  type        = "self_hosted"
  name        = local.prefix
  domain      = "${local.prefix}.${local.workers_dev}.workers.dev"
  allowed_idps = [local.idp_id]

  policies = [{
    id         = cloudflare_zero_trust_access_policy.allow_authenticated.id
    precedence = 1
  }]
}
