variable "TAG" { default = "latest" }
variable "REGISTRY" { default = "ghcr.io/m4milaad" }

group "default" { targets = ["api", "planner", "web", "ai", "package"] }

target "base" {
  labels = {
    "org.opencontainers.image.source" = "https://github.com/m4milaad/schedule-savvy-schedules"
    "org.opencontainers.image.version" = TAG
    "org.opencontainers.image.licenses" = "LicenseRef-Acadex"
  }
}
target "api" {
  inherits = ["base"]
  labels = { "org.opencontainers.image.description" = "Acadex Django server and background workers" }
  context = "api"
  dockerfile = "Dockerfile.v1"
  tags = ["${REGISTRY}/acadex-api:${TAG}"]
}
target "planner" {
  inherits = ["base"]
  labels = { "org.opencontainers.image.description" = "Acadex exam timetable planner" }
  dockerfile = "deploy/web.Dockerfile"
  target = "planner"
  tags = ["${REGISTRY}/acadex-planner:${TAG}"]
}
target "web" {
  inherits = ["base"]
  labels = { "org.opencontainers.image.description" = "Acadex website" }
  dockerfile = "deploy/web.Dockerfile"
  tags = ["${REGISTRY}/acadex-web:${TAG}"]
}
target "ai" {
  inherits = ["base"]
  labels = { "org.opencontainers.image.description" = "Acadex help search for the chatbot" }
  dockerfile = "deploy/inference.Dockerfile"
  tags = ["${REGISTRY}/acadex-ai:${TAG}"]
}
target "package" {
  inherits = ["base"]
  labels = { "org.opencontainers.image.description" = "Acadex installer. Start here: writes the Compose files, secrets and test accounts" }
  dockerfile = "deploy/package.Dockerfile"
  args = { TAG = TAG }
  tags = ["${REGISTRY}/acadex:${TAG}"]
}
