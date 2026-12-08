import { ArrowUpRight, FolderOpen, GitBranch, Plus } from 'lucide-react'
import type { ProjectItem } from '../domain/types'

export function ProjectsView({ projects }: { projects: ProjectItem[] }) {
  return (
    <section className="workspace-view page-width">
      <div className="eyebrow">YOUR WORKSPACE</div>
      <div className="workspace-heading"><div><h1>Projects</h1><p>Give every idea a home, then let your bots help it move.</p></div><button className="primary-action"><Plus size={16} /> New project</button></div>
      <div className="project-grid">{projects.map(project => <button key={project.id} className="project-card"><div className="project-card-top"><span className="project-color" style={{ background: project.color }} /><span className="project-meta"><GitBranch size={13} /> {project.folders} folders</span><ArrowUpRight size={17} className="muted-icon" /></div><h2>{project.name}</h2><p>{project.description}</p><div className="project-card-bottom"><span><FolderOpen size={14} /> {project.sessions} conversations</span><span>Open <ArrowUpRight size={14} /></span></div></button>)}</div>
    </section>
  )
}

