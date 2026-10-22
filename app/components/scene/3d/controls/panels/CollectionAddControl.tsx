'use client'

import { useState } from 'react'
import type { BookConfig } from '../../objects'
import { useNotice } from '../../../Notice'

interface CollectionAddControlProps {
  onBookCreate: (config: BookConfig) => void
}

export default function CollectionAddControl({ onBookCreate }: CollectionAddControlProps) {
  const [showBookCreator, setShowBookCreator] = useState(false)
  const notify = useNotice()
  const [bookTitle, setBookTitle] = useState('')
  const [bookThickness, setBookThickness] = useState(3)
  const [bookAspectRatio, setBookAspectRatio] = useState(1)
  const [imageFile, setImageFile] = useState<File | null>(null)

  const handleImageUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      setImageFile(file)
    }
  }

  const handleBookCreate = () => {
    if (!imageFile || !bookTitle.trim()) {
      notify('책 제목과 표지 이미지를 모두 넣어주세요.')
      return
    }

    // object URL은 책 모델이 텍스처를 읽은 뒤 해제한다
    const imageUrl = URL.createObjectURL(imageFile)
    onBookCreate({ imageUrl, thickness: bookThickness, aspectRatio: bookAspectRatio, title: bookTitle.trim() })
    
    // 리셋
    setShowBookCreator(false)
    setBookTitle('')
    setBookThickness(3)
    setBookAspectRatio(1)
    setImageFile(null)
  }

  return (
    <div className="bg-gray-200 p-4 rounded-none shadow-inner w-full aspect-square">
      <h3 className="text-xs font-bold mb-3 text-black font-w95fa">
        Add Collection
      </h3>
      
      <div className="space-y-3">
        {/* 책 생성 버튼 */}
        <button
          onClick={() => setShowBookCreator(!showBookCreator)}
          className="w-full flex items-center p-3 bg-blue-300 rounded-none
                     hover:bg-blue-400 transition-colors"
          style={{ border: 'none' }}
        >
          <span className="text-lg mr-3">📚</span>
          <div className="text-left">
            <div className="text-xs font-medium text-black font-w95fa">Create Book</div>
            <div className="text-xs text-gray-700 font-w95fa">Create book with custom image</div>
          </div>
        </button>

        {/* 책 생성 모달 */}
        {showBookCreator && (
          <div className="mt-4 p-3 bg-custom-white shadow-inner">
            <h4 className="text-xs font-bold mb-3 text-black font-w95fa">Create Book</h4>
            
            <div className="space-y-3">
              {/* 제목 입력 */}
              <div>
                <label className="block text-xs font-medium text-black font-w95fa mb-1">
                  Book Title
                </label>
                <input
                  type="text"
                  value={bookTitle}
                  onChange={(e) => setBookTitle(e.target.value)}
                  placeholder="Enter book title"
                  className="w-full p-2 text-xs font-w95fa
                             focus:outline-none focus:bg-blue-50"
                />
              </div>

              {/* 이미지 업로드 */}
              <div>
                <label className="block text-xs font-medium text-black font-w95fa mb-1">
                  Cover Image
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="w-full text-xs font-w95fa p-1"
                />
              </div>

              {/* 두께 조절 */}
              <div>
                <label className="block text-xs font-medium text-black font-w95fa mb-1">
                  Thickness: {bookThickness}
                </label>
                <input
                  type="range"
                  min="1"
                  max="10"
                  value={bookThickness}
                  onChange={(e) => setBookThickness(parseInt(e.target.value))}
                  className="w-full"
                />
              </div>

              {/* 비율 조절 */}
              <div>
                <label className="block text-xs font-medium text-black font-w95fa mb-1">
                  Ratio: {bookAspectRatio.toFixed(1)}
                </label>
                <input
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.1"
                  value={bookAspectRatio}
                  onChange={(e) => setBookAspectRatio(parseFloat(e.target.value))}
                  className="w-full"
                />
              </div>

              {/* 버튼들 */}
              <div className="flex gap-2">
                <button
                  onClick={handleBookCreate}
                  className="flex-1 px-3 py-2 bg-green-300 text-xs font-w95fa text-black
                             hover:bg-green-400 transition-colors"
                  style={{ border: 'none' }}
                  disabled={!imageFile || !bookTitle.trim()}
                >
                  Create
                </button>
                <button
                  onClick={() => setShowBookCreator(false)}
                  className="flex-1 px-3 py-2 bg-gray-300 text-xs font-w95fa text-black
                             hover:bg-gray-400 transition-colors"
                  style={{ border: 'none' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

