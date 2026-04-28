data "dotenv" "config" {
  filename = "${path.module}/../.env"
}

locals {
  env        = data.dotenv.config.env
  account_id = lookup(local.env, "CLOUDFLARE_ACCOUNT_ID", "")
  prefix     = lookup(local.env, "RESOURCE_PREFIX", "aichat")
  tag        = lookup(local.env, "RESOURCE_TAG", "aichat")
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
