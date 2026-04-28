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

output "dynamic_routes" {
  description = "Dynamic routes created on the AI Gateway."
  value = {
    for name, route in cloudflare_ai_gateway_dynamic_routing.routes : name => {
      id   = route.id
      name = route.name
    }
  }
}
