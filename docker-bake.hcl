variable "TAG" { default = "latest" }
variable "REGISTRY" { default = "ghcr.io/m4milaad" }

group "default" { targets = ["api", "planner", "web", "ai", "package"] }

target "base" {
  labels = {
    "org.opencontainers.image.source" = "https://github.com/m4milaad/schedule-savvy-schedules"
    "org.opencontainers.image.version" = TAG
  }
}
target "api" {
  inherits = ["base"]
  context = "api"
  dockerfile = "Dockerfile.v1"
  tags = ["${REGISTRY}/acadex-api:${TAG}"]
}
target "planner" {
  inherits = ["base"]
  dockerfile = "deploy/web.Dockerfile"
  target = "planner"
  tags = ["${REGISTRY}/acadex-planner:${TAG}"]
}
target "web" {
  inherits = ["base"]
  dockerfile = "deploy/web.Dockerfile"
  tags = ["${REGISTRY}/acadex-web:${TAG}"]
}
target "ai" {
  inherits = ["base"]
  dockerfile = "deploy/inference.Dockerfile"
  tags = ["${REGISTRY}/acadex-ai:${TAG}"]
}
target "package" {
  inherits = ["base"]
  dockerfile = "deploy/package.Dockerfile"
  args = { TAG = TAG }
  tags = ["${REGISTRY}/acadex:${TAG}"]
}
