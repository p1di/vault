import { useEffect, useState } from 'react'
import type { Project } from '@/types/api'
import { fetchProjectCover, type CoverSize } from '@/api/projects'
import { resolveOfflineCoverSrc } from '@/lib/offlineStorage'

const coverCache = new Map<string, string>()
const coverRefCounts = new Map<string, number>()
const nonRevokableUrls = new Set<string>()

export function getCachedCoverUrl(
  project?: { public_id: string; cover_url?: string | null },
  size?: CoverSize
): string | null {
  if (!project?.cover_url) return null
  const cacheKey = `${project.public_id}|${project.cover_url}|${size ?? 'default'}`
  return coverCache.get(cacheKey) ?? null
}

export function preloadCover(
  project: { public_id: string; cover_url?: string | null },
  size?: CoverSize
): void {
  if (!project?.cover_url) return
  const cacheKey = `${project.public_id}|${project.cover_url}|${size ?? 'default'}`
  if (coverCache.has(cacheKey)) return

  fetchProjectCover(project.public_id, project.cover_url, size)
    .then((blob) => {
      const url = URL.createObjectURL(blob)
      retainCover(cacheKey, url)
    })
    .catch(() => {})
}

function retainCover(key: string, url: string) {
  coverCache.set(key, url)
  coverRefCounts.set(key, (coverRefCounts.get(key) ?? 0) + 1)
}

function releaseCover(key: string) {
  const nextCount = (coverRefCounts.get(key) ?? 0) - 1
  if (nextCount <= 0) {
    coverRefCounts.delete(key)
    const cachedUrl = coverCache.get(key)
    if (cachedUrl) {
      if (!nonRevokableUrls.has(cachedUrl)) {
        URL.revokeObjectURL(cachedUrl)
      }
      coverCache.delete(key)
    }
  } else {
    coverRefCounts.set(key, nextCount)
  }
}

export function useProjectCoverImage(
  project?: Pick<Project, 'public_id' | 'cover_url'> | Project,
  size?: CoverSize
) {
  const cacheKey = project?.cover_url
    ? `${project.public_id}|${project.cover_url}|${size ?? 'default'}`
    : project?.public_id
      ? `${project.public_id}|offline|${size ?? 'default'}`
      : null
  const cachedValue = cacheKey ? coverCache.get(cacheKey) ?? null : null
  if (cachedValue && cacheKey) {
    retainCover(cacheKey, cachedValue)
  }
  const [imageUrl, setImageUrl] = useState<string | null>(cachedValue)
  const [isLoading, setIsLoading] = useState(!cachedValue && !!cacheKey && !!project?.cover_url)

  useEffect(() => {
    if (!project?.public_id) {
      setImageUrl(null)
      setIsLoading(false)
      return
    }
    const currentCacheKey = project.cover_url
      ? `${project.public_id}|${project.cover_url}|${size ?? 'default'}`
      : `${project.public_id}|offline|${size ?? 'default'}`

    const cached = coverCache.get(currentCacheKey)
    if (cached) {
      if (cached !== imageUrl) {
        retainCover(currentCacheKey, cached)
        setImageUrl(cached)
      }
      setIsLoading(false)
      return () => releaseCover(currentCacheKey)
    }
    if (imageUrl && !cached) {
      setImageUrl(null)
    }

    let cancelled = false
    let localUrl: string | null = null
    setIsLoading(true)

    const loadCover = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offlineSrc = await resolveOfflineCoverSrc(project.public_id)
        if (offlineSrc) {
          nonRevokableUrls.add(offlineSrc)
          return offlineSrc
        }
      }
      if (project.cover_url) {
        try {
          const blob = await fetchProjectCover(project.public_id, project.cover_url, size)
          localUrl = URL.createObjectURL(blob)
          return localUrl
        } catch {
          const offlineSrc = await resolveOfflineCoverSrc(project.public_id)
          if (offlineSrc) {
            nonRevokableUrls.add(offlineSrc)
            return offlineSrc
          }
          return null
        }
      } else {
        const offlineSrc = await resolveOfflineCoverSrc(project.public_id)
        if (offlineSrc) {
          nonRevokableUrls.add(offlineSrc)
          return offlineSrc
        }
        return null
      }
    }

    loadCover()
      .then((resolvedUrl) => {
        if (cancelled) return
        if (resolvedUrl) {
          retainCover(currentCacheKey, resolvedUrl)
        }
        setImageUrl(resolvedUrl)
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
      if (localUrl && !coverCache.has(currentCacheKey) && !nonRevokableUrls.has(localUrl)) {
        URL.revokeObjectURL(localUrl)
      } else {
        releaseCover(currentCacheKey)
      }
    }
  }, [project?.public_id, project?.cover_url, size])

  return { imageUrl, isLoading }
}


