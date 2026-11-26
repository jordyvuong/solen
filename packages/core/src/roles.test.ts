import { describe, expect, it } from 'vitest'
import {
  ORG_ROLES,
  PROJECT_ROLES,
  canManageOrganization,
  canSeeAllProjects,
  isOrgRole,
  isProjectRole,
} from './roles'

describe('roles', () => {
  it('covers the six roles of the specification', () => {
    expect([...ORG_ROLES, ...PROJECT_ROLES]).toHaveLength(7) // "member" is the plain org seat
    expect(ORG_ROLES).toContain('admin')
    expect(ORG_ROLES).toContain('executive')
    expect(PROJECT_ROLES).toEqual(['project_manager', 'approver', 'contributor', 'guest'])
  })

  it('guards role values', () => {
    expect(isOrgRole('executive')).toBe(true)
    expect(isOrgRole('owner')).toBe(false)
    expect(isProjectRole('approver')).toBe(true)
    expect(isProjectRole('admin')).toBe(false)
  })

  it('only admins manage the organization', () => {
    expect(canManageOrganization('admin')).toBe(true)
    expect(canManageOrganization('executive')).toBe(false)
    expect(canManageOrganization('member')).toBe(false)
  })

  it('admins and executives see every project', () => {
    expect(canSeeAllProjects('admin')).toBe(true)
    expect(canSeeAllProjects('executive')).toBe(true)
    expect(canSeeAllProjects('member')).toBe(false)
  })
})
