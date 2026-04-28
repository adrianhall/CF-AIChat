output "worker" {
  description = "Worker metadata managed by Terraform."
  value = {
    id   = cloudflare_worker.aichat.id
    name = cloudflare_worker.aichat.name
  }
}

output "d1_database" {
  description = "D1 database metadata managed by Terraform."
  value = {
    id   = cloudflare_d1_database.aichat.id
    name = cloudflare_d1_database.aichat.name
  }
}

output "ai_gateway" {
  description = "AI Gateway metadata managed by Terraform."
  value = {
    id = cloudflare_ai_gateway.aichat.id
  }
}

output "access_application" {
  description = "Zero Trust Access application metadata managed by Terraform."
  value = {
    id   = cloudflare_zero_trust_access_application.aichat.id
    name = cloudflare_zero_trust_access_application.aichat.name
  }
}
