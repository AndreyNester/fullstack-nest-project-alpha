import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../../shared/api';
import { Layout } from '../../../widgets/layout';

interface DocumentCard {
	id: string;
	title: string;
	status: string;
	author: { name: string };
}

interface ProjectDetails {
	workspaceId: string;
	name: string;
	description: string | null;
	documents: DocumentCard[];
}

type SearchResult = { documents: DocumentCard[] } | { error: string };

export function ProjectPage() {
	const { id } = useParams();
	return id ? <ProjectDetailsPage key={id} projectId={id} /> : null;
}

function ProjectDetailsPage({ projectId }: { projectId: string }) {
	const [project, setProject] = useState<ProjectDetails>();
	const [title, setTitle] = useState('');
	const [content, setContent] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [searchInput, setSearchInput] = useState('');
	const [searchResponse, setSearchResponse] = useState<{
		project: ProjectDetails;
		query: string;
		result: SearchResult;
	} | null>(null);
	const query = searchInput.trim();
	const load = useCallback(
		(signal?: AbortSignal) =>
			api(`/projects/${projectId}`, { signal })
				.then((details: ProjectDetails) => {
					if (!signal?.aborted) {
						setProject(details);
					}
				})
				.catch((error: unknown) => {
					if (!signal?.aborted) {
						setError(error instanceof Error ? error.message : 'Не удалось загрузить проект');
					}
				}),
		[projectId],
	);

	useEffect(() => {
		const controller = new AbortController();
		void load(controller.signal);
		return () => controller.abort();
	}, [load]);

	useEffect(() => {
		if (!project || query.length < 2) {
			return;
		}

		const controller = new AbortController();
		const timeout = window.setTimeout(async () => {
			let result: SearchResult;
			try {
				const documents: DocumentCard[] = await api(
					`/workspaces/${project.workspaceId}/documents/search?q=${encodeURIComponent(query)}&limit=20&offset=0`,
					{ signal: controller.signal },
				);
				result = { documents };
			} catch (error) {
				result = { error: error instanceof Error ? error.message : 'Не удалось выполнить поиск' };
			}
			if (!controller.signal.aborted) {
				setSearchResponse({ project, query, result });
			}
		}, 300);

		return () => {
			window.clearTimeout(timeout);
			controller.abort();
		};
	}, [project, query]);

	if (error) {
		return (
			<Layout>
				<p>!Ошибка: {error}</p>
			</Layout>
		);
	}

	if (!project) {
		return (
			<Layout>
				<p>Загрузка...</p>
			</Layout>
		);
	}

	const isSearchActive = query.length >= 2;
	const result =
		searchResponse?.project === project && searchResponse.query === query
			? searchResponse.result
			: null;
	const matches = result && 'documents' in result ? result.documents : null;
	const documents = isSearchActive ? (matches ?? []) : project.documents;

	return (
		<Layout>
			<Link to="/projects">← Проекты</Link>
			<h1>{project.name}</h1>
			<p>{project.description}</p>
			<label htmlFor="document-search">Поиск по документам рабочего пространства</label>
			<input
				id="document-search"
				type="search"
				value={searchInput}
				onChange={(event) => {
					const value = event.target.value;
					setSearchInput(value);
					if (value.trim() !== query) {
						setSearchResponse(null);
					}
				}}
			/>
			<h2>Документы ({documents.length})</h2>
			{query.length === 1 && <p>Введите минимум два символа.</p>}
			{isSearchActive && !result && <p role="status">Поиск...</p>}
			{result && 'error' in result && (
				<p className="error" role="alert">
					Ошибка поиска. {result.error}
				</p>
			)}
			{matches?.length === 0 && <p role="status">Документы не найдены</p>}
			{documents.map((doc) => (
				<Link className="doc" to={`/documents/${doc.id}`} key={doc.id}>
					<b>{doc.title}</b>
					<span>
						{doc.status} · {doc.author.name}
					</span>
				</Link>
			))}
			<section className="card">
				<h2>Новый документ</h2>
				<input
					placeholder="Заголовок"
					value={title}
					onChange={(event) => setTitle(event.target.value)}
				/>
				<textarea
					placeholder="Содержание"
					value={content}
					onChange={(event) => setContent(event.target.value)}
				/>
				<button
					onClick={async () => {
						await api(`/projects/${projectId}/documents`, {
							method: 'POST',
							body: JSON.stringify({
								title,
								content,
								status: 'DRAFT',
							}),
						});
						setTitle('');
						setContent('');
						load();
					}}
				>
					Создать
				</button>
			</section>
		</Layout>
	);
}
