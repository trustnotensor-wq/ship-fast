import { GalleryPage } from './GalleryPage'

/** /my-sites reuses the shared gallery layout with the viewer's own sessions. */
export const MySitesPage = () => <GalleryPage scope="owned" />
