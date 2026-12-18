# Builds all five production images in parallel with shared BuildKit cache mounts.
# Locally: docker buildx bake -f deploy/docker-bake.hcl --load
# In CI:   GHA_CACHE=1 BUILD_ID=<sha> via docker/bake-action@v7.
variable "REGISTRY" {
  default = "ghcr.io/dazbee-ai"
}

variable "BUILD_ID" {
  default = "dev"
}

variable "GHA_CACHE" {
  default = ""
}

group "default" {
  targets = ["web", "api", "sync", "mcp", "worker"]
}

target "_common" {
  context = "."
  args = {
    BUILD_ID = BUILD_ID
  }
}

target "web" {
  inherits   = ["_common"]
  dockerfile = "apps/web/Dockerfile"
  tags       = ["${REGISTRY}/dazbee-web:${BUILD_ID}"]
  cache-from = GHA_CACHE != "" ? ["type=gha,scope=web"] : []
  cache-to   = GHA_CACHE != "" ? ["type=gha,scope=web,mode=max"] : []
}

target "api" {
  inherits   = ["_common"]
  dockerfile = "apps/api/Dockerfile"
  tags       = ["${REGISTRY}/dazbee-api:${BUILD_ID}"]
  cache-from = GHA_CACHE != "" ? ["type=gha,scope=api"] : []
  cache-to   = GHA_CACHE != "" ? ["type=gha,scope=api,mode=max"] : []
}

target "sync" {
  inherits   = ["_common"]
  dockerfile = "apps/sync/Dockerfile"
  tags       = ["${REGISTRY}/dazbee-sync:${BUILD_ID}"]
  cache-from = GHA_CACHE != "" ? ["type=gha,scope=sync"] : []
  cache-to   = GHA_CACHE != "" ? ["type=gha,scope=sync,mode=max"] : []
}

target "mcp" {
  inherits   = ["_common"]
  dockerfile = "apps/mcp/Dockerfile"
  tags       = ["${REGISTRY}/dazbee-mcp:${BUILD_ID}"]
  cache-from = GHA_CACHE != "" ? ["type=gha,scope=mcp"] : []
  cache-to   = GHA_CACHE != "" ? ["type=gha,scope=mcp,mode=max"] : []
}

target "worker" {
  inherits   = ["_common"]
  dockerfile = "apps/worker/Dockerfile"
  tags       = ["${REGISTRY}/dazbee-worker:${BUILD_ID}"]
  cache-from = GHA_CACHE != "" ? ["type=gha,scope=worker"] : []
  cache-to   = GHA_CACHE != "" ? ["type=gha,scope=worker,mode=max"] : []
}
