import { HttpClient, HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_URL } from '../config/api.config';

export interface UploadResponse {
  contentId: string;
  title: string;
  genre: string;
  status: string;
  storageUrl: string;
  fileSizeBytes: number;
}

@Injectable({ providedIn: 'root' })
export class UploadService {
  private readonly http = inject(HttpClient);

  uploadVideo(
    file: File,
    title: string,
    description: string,
    genre: string
  ): Observable<HttpEvent<UploadResponse>> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    formData.append('title', title);
    formData.append('description', description);
    formData.append('genre', genre);

    return this.http.post<UploadResponse>(`${API_URL}/content/upload`, formData, {
      observe: 'events',
      reportProgress: true,
    });
  }
}
