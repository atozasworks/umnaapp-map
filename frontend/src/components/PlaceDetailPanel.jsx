import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslate } from '../lib/i18n'
import api from '../services/api'
import TranslatedLabel from './TranslatedLabel'
import PlaceHistoryTab from './PlaceHistoryTab'
import ClaimBusinessModal from './ClaimBusinessModal'
import ApprovalStatusBadge from './ApprovalStatusBadge'
import { canDeletePlace, isPlaceOwner } from '../utils/placeOwnership'
import {
  formatPlaceAddressLine,
  getPlacePhotoUrls,
  getGoogleReviewsList,
  getStoredRating,
  getStoredReviewCount,
  getCachedNearbyPlaces,
} from '../utils/placeDisplay'
import { displayCategoryForPlace } from '../utils/googlePlaceCategory'
import { isFestivalPlace, festivalStatus, festivalCountdownLabel, formatFestivalWindow } from '../utils/festival'
import { isOsmPlace, isPersistedPlaceId } from '../utils/placeSource'
import { getAppOrigin } from '../utils/apiBase'

const CATEGORY_ICONS = {
  Restaurant: '🍽️', Hospital: '🏥', Hotel: '🏨', Parking: '🅿️', Shop: '🛍️',
  'Grocery Store': '🛒', School: '🏫', Temple: '🛕', Bank: '🏦', 'Post Office': '📮',
  'Bus Stop': '🚏', 'Police Station': '🚔', 'Petrol Pump': '⛽', 'Tourist Place': '🗺️',
  Transit: '🚌', Museum: '🏛️', Pharmacy: '💊', ATM: '🏧', Cinema: '🎬',
  Gym: '💪', Salon: '💇', Other: '📍',
}

const CATEGORY_COLORS = {
  Restaurant: '#EF4444', Hospital: '#DC2626', Hotel: '#F59E0B', Parking: '#6366F1',
  Shop: '#8B5CF6', 'Grocery Store': '#A855F7', School: '#3B82F6', Temple: '#F97316',
  Bank: '#059669', 'Post Office': '#6366F1', 'Bus Stop': '#0EA5E9', 'Police Station': '#DC2626',
  'Petrol Pump': '#EAB308', 'Tourist Place': '#EC4899', Transit: '#0EA5E9', Museum: '#14B8A6',
  Pharmacy: '#10B981', ATM: '#84CC16', Cinema: '#8B5CF6', Gym: '#EF4444', Salon: '#EC4899',
  Other: '#0284C7',
}

const QUICK_FACTS = {
  Restaurant: ['Dine-in', 'Takeaway', 'Delivery'],
  Hospital: ['Emergency', '24/7', 'OPD'],
  Hotel: ['Check-in', 'Check-out', 'Amenities'],
  Pharmacy: ['Prescription', 'OTC Medicines', '24/7'],
  Bank: ['ATM', 'Deposits', 'Loans'],
  Temple: ['Darshan', 'Prasad', 'Events'],
  School: ['Pre-K – 10', 'Co-Ed', 'English Medium'],
  Museum: ['Heritage', 'Exhibits', 'Guided Tours'],
  Cinema: ['Movies', 'Tickets', 'Snacks'],
  Gym: ['Cardio', 'Weights', 'Classes'],
}

const StarRating = ({ value, onChange, readonly = false }) => (
  <div className="flex gap-0.5">
    {[1, 2, 3, 4, 5].map((star) => (
      <button
        key={star}
        type="button"
        disabled={readonly}
        onClick={() => onChange && onChange(star)}
        className={`text-xl leading-none transition-transform ${readonly ? 'cursor-default' : 'hover:scale-110 active:scale-95'}`}
      >
        <span className={star <= value ? 'text-amber-400' : 'text-slate-200'}>★</span>
      </button>
    ))}
  </div>
)

const compressImage = (file, maxSizeKB = 400) =>
  new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      const canvas = document.createElement('canvas')
      let { width, height } = img
      const MAX = 900
      if (width > MAX || height > MAX) {
        if (width > height) { height = (height / width) * MAX; width = MAX }
        else { width = (width / height) * MAX; height = MAX }
      }
      canvas.width = width; canvas.height = height
      canvas.getContext('2d').drawImage(img, 0, 0, width, height)
      for (let q = 0.85; q >= 0.3; q -= 0.1) {
        const dataUrl = canvas.toDataURL('image/jpeg', q)
        if (dataUrl.length < maxSizeKB * 1024 * 1.37) { resolve(dataUrl); return }
      }
      resolve(canvas.toDataURL('image/jpeg', 0.3))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image load failed')) }
    img.src = url
  })

export default function PlaceDetailPanel({
  place,
  onClose,
  onDirections,
  onSave,
  onUnsave,
  onEdit,
  onDelete,
  onNearbySelect,
  currentUser,
  isSaved,
  deletingId,
  stackedWithSidebar = false,
}) {
  const tDirections = useTranslate('Directions')
  const tSaved = useTranslate('Saved')
  const tSave = useTranslate('Save')
  const tPhotos = useTranslate('Photos')
  const tShare = useTranslate('Share')
  const tCopied = useTranslate('Copied!')
  const tOverview = useTranslate('Overview')
  const tReviews = useTranslate('Reviews')
  const tPhotosTab = useTranslate('Photos')
  const tHistory = useTranslate('History')

  const [entered, setEntered] = useState(false)
  const [isExiting, setIsExiting] = useState(false)
  const [address, setAddress] = useState(null)
  const [addressLoading, setAddressLoading] = useState(true)
  const [reviews, setReviews] = useState([])
  const [avgRating, setAvgRating] = useState(null)
  const [reviewsLoading, setReviewsLoading] = useState(true)
  const [photos, setPhotos] = useState([])
  const [photosLoading, setPhotosLoading] = useState(true)
  const [nearby, setNearby] = useState([])
  const [nearbyLoading, setNearbyLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('overview')
  const [businessOpen, setBusinessOpen] = useState(true)
  const [hoursExpanded, setHoursExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const [showLabelInput, setShowLabelInput] = useState(false)
  const [labelInput, setLabelInput] = useState('')
  const [savedLabel, setSavedLabel] = useState(null)
  const [savingLabel, setSavingLabel] = useState(false)
  const [reviewRating, setReviewRating] = useState(0)
  const [reviewComment, setReviewComment] = useState('')
  const [submittingReview, setSubmittingReview] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const [editingReview, setEditingReview] = useState(false)
  const [deletingReviewId, setDeletingReviewId] = useState(null)
  const [claimState, setClaimState] = useState({ claim: null, verified: false, claimedByMe: false })
  const [showClaimModal, setShowClaimModal] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [infoMsg, setInfoMsg] = useState(null)
  const showInfo = (msg) => { setInfoMsg(msg); setTimeout(() => setInfoMsg(null), 3000) }
  const photoInputRef = useRef(null)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [photoError, setPhotoError] = useState(null)
  const [deletingPhotoId, setDeletingPhotoId] = useState(null)
  const [lightboxPhoto, setLightboxPhoto] = useState(null)
  const [heroIndex, setHeroIndex] = useState(0)

  // Google-Maps-style crowd contributions (fill missing info)
  const [contribPhone, setContribPhone] = useState(null)
  const [contribWebsite, setContribWebsite] = useState(null)
  const [contribHours, setContribHours] = useState(null)
  const [editingContact, setEditingContact] = useState(null) // 'phone' | 'website' | null
  const [contactInput, setContactInput] = useState('')
  const [savingContact, setSavingContact] = useState(false)
  const [editingHours, setEditingHours] = useState(false)
  const [hoursDraft, setHoursDraft] = useState(() => Array(7).fill(''))
  const [savingHours, setSavingHours] = useState(false)

  const isDbPlace = isPersistedPlaceId(place?.id) && place?._isDbPlace !== false
  const placeIsOsm = isOsmPlace(place)
  const hasUnifiedDetail = isDbPlace || placeIsOsm

  useEffect(() => { const t = setTimeout(() => setEntered(true), 16); return () => clearTimeout(t) }, [])

  useEffect(() => {
    if (!place) return
    setAddressLoading(true); setAddress(null)
    setReviewsLoading(true); setReviews([]); setAvgRating(null)
    setPhotosLoading(true); setPhotos([])
    setNearbyLoading(true); setNearby([])
    setActiveTab('overview')
    setReviewRating(0); setReviewComment(''); setReviewError(null); setEditingReview(false)
    setSavedLabel(null); setLabelInput(''); setShowLabelInput(false)
    setClaimState({ claim: null, verified: false, claimedByMe: false }); setShowClaimModal(false)
    setHoursExpanded(false)
    setHeroIndex(0)
    setContribPhone(null); setContribWebsite(null); setContribHours(null)
    setEditingContact(null); setContactInput(''); setEditingHours(false); setHoursDraft(Array(7).fill(''))

    const hours = place.opening_hours ?? place.openingHours
    if (hours && typeof hours.open_now === 'boolean') {
      setBusinessOpen(hours.open_now)
    } else {
      const status = place.business_status ?? place.businessStatus
      if (status === 'CLOSED_PERMANENTLY' || status === 'CLOSED_TEMPORARILY') {
        setBusinessOpen(false)
      } else if (status === 'OPERATIONAL') {
        setBusinessOpen(true)
      }
    }

    api.get('/map/reverse', { params: { lat: place.latitude, lng: place.longitude } })
      .then(({ data }) => setAddress(data.address || null))
      .catch(() => setAddress(null))
      .finally(() => setAddressLoading(false))

    if (isDbPlace) {
      api.get(`/map/places/${place.id}/reviews`)
        .then(({ data }) => { setReviews(data.reviews || []); setAvgRating(data.avgRating) })
        .catch(() => { setReviews([]); setAvgRating(null) })
        .finally(() => setReviewsLoading(false))

      api.get(`/map/places/${place.id}/photos`)
        .then(({ data }) => setPhotos(data.photos || []))
        .catch(() => setPhotos([]))
        .finally(() => setPhotosLoading(false))

      if (currentUser) {
        api.get(`/map/places/${place.id}/label`)
          .then(({ data }) => {
            if (data.label) { setSavedLabel(data.label.label); setLabelInput(data.label.label) }
          })
          .catch(() => {})

        api.get(`/map/places/${place.id}/claim`)
          .then(({ data }) => setClaimState({
            claim: data.claim || null,
            verified: Boolean(data.verified),
            claimedByMe: Boolean(data.claimedByMe),
          }))
          .catch(() => {})
      }
    } else {
      setReviewsLoading(false)
      setPhotosLoading(false)
    }

    if (hasUnifiedDetail) {
      const nearbyParams = {}
      if (place.latitude != null && place.longitude != null) {
        nearbyParams.lat = place.latitude
        nearbyParams.lng = place.longitude
      }
      api.get(`/map/places/${encodeURIComponent(place.id)}/nearby`, { params: nearbyParams })
        .then(({ data }) => {
          const list = Array.isArray(data) ? data : []
          if (list.length > 0) {
            setNearby(list)
          } else {
            setNearby(getCachedNearbyPlaces(place))
          }
        })
        .catch(() => setNearby(getCachedNearbyPlaces(place)))
        .finally(() => setNearbyLoading(false))
    } else {
      setNearbyLoading(false)
      setNearby(getCachedNearbyPlaces(place))
    }
  }, [place?.id, isDbPlace, hasUnifiedDetail, currentUser])

  useEffect(() => {
    if (!place) return
    const cached = getCachedNearbyPlaces(place)
    if (cached.length > 0) {
      setNearby((prev) => (prev.length > 0 ? prev : cached))
    }
  }, [place?.nearby_places, place?.nearbyPlaces, place?.google_photos, place?.googlePhotos, place?.description])

  const navigate = useNavigate()
  const handleClose = () => { setIsExiting(true); setTimeout(onClose, 280) }

  const name = place.place_name_en || place.name || 'Place'
  const localName = place.place_name_local
  const placeIsFestival = isFestivalPlace(place)
  const festival = placeIsFestival ? festivalStatus(place) : null
  const category = displayCategoryForPlace(place)
  const icon = CATEGORY_ICONS[category] || '📍'
  const color = CATEGORY_COLORS[category] || '#0284C7'
  const isOwner = isPlaceOwner(place, currentUser)
  const mayDelete = canDeletePlace(place, currentUser)
  const contributorName = place.user_name || place.userName || 'a user'

  const addrParts = []
  if (address) {
    if (address.road) addrParts.push(address.road)
    const locality = address.suburb || address.neighbourhood
    if (locality) addrParts.push(locality)
    const city = address.city || address.town || address.village
    if (city) addrParts.push(city)
    if (address.state) addrParts.push(address.state)
    if (address.country) addrParts.push(address.country)
  }
  const addrString = addrParts.join(', ')
    || formatPlaceAddressLine(place)
    || null
  const openingHours = place.opening_hours ?? place.openingHours
  const baseWeekdayHours = Array.isArray(openingHours?.weekday_text) ? openingHours.weekday_text : []
  const weekdayHours = contribHours ?? baseWeekdayHours
  const hasOpenNow = typeof openingHours?.open_now === 'boolean'
  const showHoursSection = weekdayHours.length > 0
  const showStatusToggle = hasOpenNow || (isDbPlace && !showHoursSection)
  const description = place.description ? String(place.description).trim() : ''
  const phone = contribPhone ?? (place.phone ? String(place.phone).trim() : '')
  const website = contribWebsite ?? (place.website ? String(place.website).trim() : '')
  // Any signed-in user may add missing info to persisted places (Google-Maps style).
  const canContribute = Boolean(currentUser) && isDbPlace
  const googleReviews = getGoogleReviewsList(place)
  const storedRating = getStoredRating(place)
  const storedReviewCount = getStoredReviewCount(place)
  const displayRating = avgRating ?? storedRating
  const displayReviewCount = reviews.length || storedReviewCount || googleReviews.length

  const heroPhotos = useMemo(() => {
    const external = getPlacePhotoUrls(place)
    const user = photos.map((p) => p.dataUrl).filter(Boolean)
    return [...external, ...user]
  }, [place, photos])

  const heroPhoto = heroPhotos[heroIndex] || heroPhotos[0] || null

  const handleShare = async () => {
    // Our own link, so it opens this place on this map (not Google Maps). The id opens
    // the details; the coordinates are the fallback when the place cannot be loaded.
    const query = new URLSearchParams()
    if (hasUnifiedDetail && place.id != null) query.set('place', String(place.id))
    query.set('lat', Number(place.latitude).toFixed(6))
    query.set('lng', Number(place.longitude).toFixed(6))
    query.set('z', '17')
    const mapUrl = `${getAppOrigin()}/?${query.toString()}`
    const text = `${name} (${category})`
    if (navigator.share) {
      try {
        await navigator.share({ title: text, text: addrString || name, url: mapUrl })
      } catch {
        // User cancelled share sheet or share failed — ignore.
      }
    } else {
      try {
        await navigator.clipboard.writeText(`${text}\n${addrString ? addrString + '\n' : ''}${mapUrl}`)
        setCopied(true); setTimeout(() => setCopied(false), 2500)
      } catch {
        // Clipboard unavailable — ignore.
      }
    }
  }

  const handleSubmitReview = async (e) => {
    e.preventDefault()
    if (reviewRating === 0) { setReviewError('Please select a star rating.'); return }
    setSubmittingReview(true); setReviewError(null)
    try {
      const { data } = await api.post(`/map/places/${place.id}/reviews`, {
        rating: reviewRating, comment: reviewComment.trim() || undefined,
      })
      setReviews((prev) => {
        const rest = prev.filter((r) => r.userId !== currentUser.id)
        const updated = [data, ...rest]
        setAvgRating(Math.round((updated.reduce((s, r) => s + r.rating, 0) / updated.length) * 10) / 10)
        return updated
      })
      setReviewComment(''); setReviewRating(0); setEditingReview(false)
    } catch (err) {
      setReviewError(err.response?.data?.message || 'Failed to submit review.')
    } finally { setSubmittingReview(false) }
  }

  const handleStartEditReview = (review) => {
    setReviewRating(review.rating)
    setReviewComment(review.comment || '')
    setReviewError(null)
    setEditingReview(true)
  }

  const handleSaveLabel = async () => {
    const value = labelInput.trim()
    setSavingLabel(true)
    try {
      if (!value) {
        await api.delete(`/map/places/${place.id}/label`)
        setSavedLabel(null)
        setShowLabelInput(false)
      } else {
        const { data } = await api.put(`/map/places/${place.id}/label`, { label: value })
        setSavedLabel(data.label?.label || value)
        setShowLabelInput(false)
      }
    } catch (err) {
      showInfo(err.response?.data?.error || 'Failed to save label.')
    } finally { setSavingLabel(false) }
  }

  const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

  const openContactEditor = (field, value = '') => {
    setEditingContact(field)
    setContactInput(value)
  }

  const parseHoursToDraft = (lines) => {
    const draft = Array(7).fill('')
    ;(Array.isArray(lines) ? lines : []).forEach((line) => {
      const text = String(line || '')
      const idx = WEEKDAYS.findIndex((d) => text.toLowerCase().startsWith(d.toLowerCase()))
      if (idx < 0) return
      const colon = text.indexOf(':')
      let val = colon >= 0 ? text.slice(colon + 1).trim() : ''
      if (/^closed$/i.test(val)) val = ''
      draft[idx] = val
    })
    return draft
  }

  const startEditHours = () => {
    setHoursDraft(parseHoursToDraft(weekdayHours))
    setEditingHours(true)
  }

  const handleAddContact = async (field) => {
    const value = contactInput.trim()
    if (!value) return
    setSavingContact(true)
    try {
      const payload = field === 'phone' ? { phone: value } : { website: value }
      const { data } = await api.post(`/map/places/${place.id}/contribute`, payload)
      if (field === 'phone') setContribPhone(data.phone || value)
      else setContribWebsite(data.website || value)
      setEditingContact(null); setContactInput('')
      showInfo('Thanks! Your contribution was saved.')
    } catch (err) {
      showInfo(err.response?.data?.error || 'Failed to add info.')
    } finally { setSavingContact(false) }
  }

  const handleAddHours = async () => {
    if (!hoursDraft.some((v) => (v || '').trim())) {
      showInfo('Enter hours for at least one day.')
      return
    }
    const lines = WEEKDAYS.map((day, i) => {
      const v = (hoursDraft[i] || '').trim()
      return `${day}: ${v || 'Closed'}`
    })
    setSavingHours(true)
    try {
      const { data } = await api.post(`/map/places/${place.id}/contribute`, { weekdayHours: lines })
      const saved = data.opening_hours?.weekday_text
      setContribHours(Array.isArray(saved) && saved.length ? saved : lines)
      setEditingHours(false); setHoursDraft(Array(7).fill('')); setHoursExpanded(true)
      showInfo('Thanks! Opening hours were saved.')
    } catch (err) {
      showInfo(err.response?.data?.error || 'Failed to add hours.')
    } finally { setSavingHours(false) }
  }

  const handleClaimSubmitted = (claim) => {
    setClaimState((prev) => ({ ...prev, claim }))
    setShowClaimModal(false)
    showInfo('Claim submitted. An admin will review it shortly.')
  }

  const handleDeleteReview = async (reviewId) => {
    setDeletingReviewId(reviewId)
    try {
      await api.delete(`/map/places/${place.id}/reviews/${reviewId}`)
      setReviews((prev) => {
        const updated = prev.filter((r) => r.id !== reviewId)
        const avg = updated.length ? updated.reduce((s, r) => s + r.rating, 0) / updated.length : null
        setAvgRating(avg ? Math.round(avg * 10) / 10 : null)
        return updated
      })
    } catch {
      // Delete failed — UI stays unchanged; spinner cleared in finally.
    } finally {
      setDeletingReviewId(null)
    }
  }

  const handlePhotoFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    setUploadingPhoto(true); setPhotoError(null)
    try {
      const dataUrl = await compressImage(file)
      const { data } = await api.post(`/map/places/${place.id}/photos`, { dataUrl })
      setPhotos((prev) => [data, ...prev])
    } catch (err) {
      setPhotoError(err.response?.data?.error || 'Failed to upload photo.')
    } finally { setUploadingPhoto(false); e.target.value = '' }
  }

  const handleDeletePhoto = async (photoId) => {
    setDeletingPhotoId(photoId)
    try {
      await api.delete(`/map/places/${place.id}/photos/${photoId}`)
      setPhotos((prev) => prev.filter((p) => p.id !== photoId))
    } catch {
      // Delete failed — UI stays unchanged; spinner cleared in finally.
    } finally {
      setDeletingPhotoId(null)
    }
  }

  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 640
  const panelTransform = (!entered || isExiting) ? (isDesktop ? 'translateX(-100%)' : 'translateY(100%)') : 'none'
  const formattedDate = place.createdAt
    ? new Date(place.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : null
  const myReview = reviews.find((r) => r.userId === currentUser?.id)
  const TABS = useMemo(
    () => [
      { id: 'overview', label: tOverview },
      {
        id: 'reviews',
        label: `${tReviews}${displayReviewCount ? ` (${displayReviewCount})` : ''}`,
      },
      {
        id: 'photos',
        label: `${tPhotosTab}${heroPhotos.length ? ` (${heroPhotos.length})` : ''}`,
      },
      { id: 'history', label: tHistory },
    ],
    [tOverview, tReviews, tPhotosTab, tHistory, displayReviewCount, heroPhotos.length]
  )

  return (
    <>
      {/* Backdrop (mobile) */}
      <div
        className="absolute inset-0 z-40 sm:hidden pointer-events-auto"
        style={{
          background: entered && !isExiting ? 'rgba(0,0,0,0.22)' : 'transparent',
          transition: 'background 300ms',
        }}
        onClick={handleClose}
      />

      {/* Lightbox */}
      {lightboxPhoto && (
        <div className="fixed inset-0 z-[200] bg-black/90 flex items-center justify-center" onClick={() => setLightboxPhoto(null)}>
          <img src={lightboxPhoto} alt="Photo" className="max-w-full max-h-full object-contain rounded" />
          <button onClick={() => setLightboxPhoto(null)} className="absolute top-4 right-4 text-white/80 hover:text-white text-3xl leading-none">✕</button>
        </div>
      )}

      {/* Claim business */}
      {showClaimModal && (
        <ClaimBusinessModal
          place={place}
          existingClaim={claimState.claim}
          onClose={() => setShowClaimModal(false)}
          onSubmitted={handleClaimSubmitted}
        />
      )}

      {/* Panel */}
      <div
        className={`absolute z-50 bg-white shadow-2xl flex flex-col overflow-hidden pointer-events-auto
          bottom-0 left-0 right-0 max-h-[92vh] rounded-t-2xl
          sm:inset-y-0 sm:right-auto sm:w-[400px] sm:max-h-none sm:rounded-none
          ${stackedWithSidebar ? 'sm:left-[min(100vw,24rem)]' : 'sm:left-0'}`}
        style={{ transform: panelTransform, transition: 'transform 300ms cubic-bezier(0.4,0,0.2,1)' }}
      >
        {/* Mobile handle */}
        <div className="sm:hidden flex justify-center pt-3 pb-1 flex-shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-200" />
        </div>

        {/* Info toast banner */}
        {infoMsg && (
          <div className="mx-3 mt-2 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-700 text-white text-xs font-medium shadow-lg animate-fade-in">
            <span>ℹ️</span>
            <span className="flex-1">{infoMsg}</span>
            <button onClick={() => setInfoMsg(null)} className="opacity-70 hover:opacity-100">✕</button>
          </div>
        )}

        {/* Desktop close bar */}
        <div className="hidden sm:flex items-center justify-end px-3 flex-shrink-0" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
          <button onClick={handleClose} className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors" aria-label="Close">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto overscroll-contain">

          {/* Hero */}
          <div className="relative h-44 sm:h-52 flex-shrink-0 overflow-hidden bg-slate-100">
            {heroPhoto ? (
              <>
                <img
                  src={heroPhoto}
                  alt={name}
                  className="w-full h-full object-cover cursor-pointer"
                  onClick={() => setLightboxPhoto(heroPhoto)}
                  decoding="async"
                  fetchPriority="high"
                />
                {heroPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setHeroIndex((i) => (i - 1 + heroPhotos.length) % heroPhotos.length)
                      }}
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/40 text-white flex items-center justify-center"
                      aria-label="Previous photo"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setHeroIndex((i) => (i + 1) % heroPhotos.length)
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/40 text-white flex items-center justify-center"
                      aria-label="Next photo"
                    >
                      ›
                    </button>
                    <div className="absolute bottom-14 left-0 right-0 flex justify-center gap-1">
                      {heroPhotos.map((_, idx) => (
                        <span
                          key={idx}
                          className={`w-1.5 h-1.5 rounded-full ${idx === heroIndex ? 'bg-white' : 'bg-white/50'}`}
                        />
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-6xl" style={{ background: `linear-gradient(135deg, ${color}22 0%, ${color}44 100%)` }}>
                {icon}
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="absolute bottom-3 left-4 right-10">
              <h2 className="text-white font-bold text-lg leading-tight drop-shadow">{name}</h2>
              {localName && localName !== name && <p className="text-white/80 text-xs mt-0.5">{localName}</p>}
            </div>
            <button onClick={handleClose} className="sm:hidden absolute top-3 right-3 w-8 h-8 rounded-full bg-black/40 flex items-center justify-center text-white">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>

          {/* Category + Rating */}
          <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center text-xs font-semibold px-2.5 py-1 rounded-full" style={{ background: `${color}18`, color }}>
                {icon}<span className="ml-1"><TranslatedLabel text={category} /></span>
              </span>
              {isOwner && <span className="text-xs text-slate-400">· Added by you</span>}
              {!isOwner && placeIsOsm && (
                <span className="text-xs text-slate-400">· OpenStreetMap</span>
              )}
              {!isOwner && !placeIsOsm && contributorName && (
                <span className="text-xs text-slate-400">· Added by {contributorName}</span>
              )}
              {(isOwner || currentUser?.isPlaceDeleteAdmin) && place.approvalStatus && place.approvalStatus !== 'approved' && (
                <ApprovalStatusBadge status={place.approvalStatus} />
              )}
              {claimState.verified && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full" title="Verified business owner">
                  <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
                  Verified
                </span>
              )}
            </div>
            {displayRating != null && (
              <div className="flex items-center gap-1 flex-shrink-0">
                <span className="text-amber-400 text-sm">★</span>
                <span className="text-sm font-bold text-slate-700">{displayRating}</span>
                {displayReviewCount > 0 && (
                  <span className="text-xs text-slate-400">({displayReviewCount})</span>
                )}
              </div>
            )}
          </div>

          {/* Festival / jatre window + countdown */}
          {festival && (
            <div className="mx-4 mb-2 rounded-xl border border-fuchsia-200 bg-fuchsia-50/70 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-base leading-none" aria-hidden>🎪</span>
                {festival.active ? (
                  <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">
                    Live now
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-fuchsia-100 text-fuchsia-700">
                    {festivalCountdownLabel(festival)}
                  </span>
                )}
                {festival.recurrence === 'yearly' && (
                  <span className="text-[11px] text-slate-400">· repeats yearly</span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1.5">{formatFestivalWindow(festival)}</p>
              {festival.active && (
                <p className="text-xs font-medium text-green-600 mt-0.5">{festivalCountdownLabel(festival)}</p>
              )}
              {!festival.active && (
                <p className="text-[11px] text-slate-400 mt-0.5">
                  This place only appears on the map during the festival window.
                </p>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="px-3 pb-3 border-b border-slate-100 grid grid-cols-4 gap-1">
            {[
              { key: 'dir', label: tDirections, color: '#4285F4', onClick: () => onDirections && onDirections(place),
                icon: <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" /></svg> },
              { key: 'save', label: isSaved ? tSaved : tSave, color: isSaved ? '#34A853' : '#0F9D58',
                onClick: () => {
                  if (isSaved) {
                    if (onUnsave) onUnsave(place)
                  } else if (onSave) {
                    onSave(place)
                  }
                },
                icon: <svg className="w-5 h-5" fill={isSaved ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3-7 3V5z" /></svg> },
              { key: 'photos', label: tPhotos, color: '#FBBC04', onClick: () => setActiveTab('photos'),
                icon: <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" /></svg> },
              { key: 'share', label: copied ? tCopied : tShare, color: '#EA4335', onClick: handleShare,
                icon: <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" /></svg> },
            ].map((a) => (
              <button key={a.key} onClick={a.onClick} className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-50 active:bg-slate-100 transition-colors min-h-[68px] justify-center">
                <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: `${a.color}15`, color: a.color }}>{a.icon}</div>
                <span className="text-[10px] font-semibold text-slate-600 text-center leading-tight">{a.label}</span>
              </button>
            ))}
          </div>

          {/* Tab Bar */}
          <div className="flex border-b border-slate-100 flex-shrink-0">
            {TABS.map((tab) => (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-2.5 text-xs font-semibold transition-colors ${activeTab === tab.id ? 'text-primary-600 border-b-2 border-primary-500' : 'text-slate-500 hover:text-slate-700'}`}
              >{tab.label}</button>
            ))}
          </div>

          {/* ── OVERVIEW TAB ── */}
          {activeTab === 'overview' && (
            <div>
              {/* Status / opening hours */}
              {editingHours ? (
                <div className="border-b border-slate-100">
                  <div className="px-5 py-3.5 space-y-2">
                    <div className="flex items-center gap-2 mb-1">
                      <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <span className="text-sm font-semibold text-slate-700">Opening hours</span>
                    </div>
                    {WEEKDAYS.map((day, i) => (
                      <div key={day} className="flex items-center gap-2">
                        <span className="text-xs text-slate-500 w-20 flex-shrink-0">{day}</span>
                        <input
                          type="text"
                          value={hoursDraft[i]}
                          maxLength={60}
                          onChange={(e) => setHoursDraft((prev) => prev.map((v, idx) => (idx === i ? e.target.value : v)))}
                          placeholder="e.g. 9 AM–9 PM or Closed"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 text-slate-700"
                        />
                      </div>
                    ))}
                    <p className="text-[11px] text-slate-400 pt-0.5">Leave a day blank to mark it Closed.</p>
                    <div className="flex gap-2 pt-1">
                      <button onClick={handleAddHours} disabled={savingHours}
                        className="flex-1 py-2 rounded-lg text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 transition-colors">
                        {savingHours ? 'Saving…' : 'Save hours'}
                      </button>
                      <button onClick={() => { setEditingHours(false); setHoursDraft(Array(7).fill('')) }}
                        className="px-4 py-2 rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-100 transition-colors">
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              ) : showStatusToggle ? (
                <div className="border-b border-slate-100">
                  <div className="flex items-center">
                    <button
                      onClick={() => (weekdayHours.length ? setHoursExpanded((e) => !e) : setBusinessOpen((b) => !b))}
                      className="flex-1 min-w-0 flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors text-left"
                    >
                      <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${businessOpen ? 'bg-green-500' : 'bg-orange-400'}`} />
                      <div className="flex-1">
                        <span className={`text-sm font-semibold ${businessOpen ? 'text-green-700' : 'text-orange-600'}`}>
                          {businessOpen ? 'Open' : 'Closed'}
                        </span>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {weekdayHours.length ? (hoursExpanded ? 'Hide hours' : 'See opening hours') : 'Tap to toggle status'}
                        </p>
                      </div>
                      {weekdayHours.length > 0 && (
                        <svg className={`w-4 h-4 text-slate-300 transition-transform ${hoursExpanded ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                      )}
                    </button>
                    {canContribute && (
                      <button
                        type="button"
                        onClick={startEditHours}
                        className="flex-shrink-0 pr-4 pl-2 py-3.5 text-slate-300 hover:text-primary-600 transition-colors"
                        title={weekdayHours.length ? 'Edit hours' : 'Add hours'}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                      </button>
                    )}
                  </div>
                  {hoursExpanded && weekdayHours.length > 0 && (
                    <div className="px-5 pb-3 -mt-1 space-y-1">
                      {weekdayHours.map((line) => (
                        <p key={line} className="text-xs text-slate-600">{line}</p>
                      ))}
                    </div>
                  )}
                </div>
              ) : showHoursSection ? (
                <div className="border-b border-slate-100">
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => setHoursExpanded((e) => !e)}
                      className="flex-1 min-w-0 flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors text-left"
                    >
                      <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <div className="flex-1">
                        <span className="text-sm font-semibold text-slate-700">Opening hours</span>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {hoursExpanded ? 'Hide hours' : 'See opening hours'}
                        </p>
                      </div>
                      <svg className={`w-4 h-4 text-slate-300 transition-transform ${hoursExpanded ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                    </button>
                    {canContribute && (
                      <button
                        type="button"
                        onClick={startEditHours}
                        className="flex-shrink-0 pr-4 pl-2 py-3.5 text-slate-300 hover:text-primary-600 transition-colors"
                        title="Edit hours"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                      </button>
                    )}
                  </div>
                  {hoursExpanded && (
                    <div className="px-5 pb-3 -mt-1 space-y-1">
                      {weekdayHours.map((line) => (
                        <p key={line} className="text-xs text-slate-600">{line}</p>
                      ))}
                    </div>
                  )}
                </div>
              ) : canContribute ? (
                <div className="border-b border-slate-100">
                  <button
                    type="button"
                    onClick={startEditHours}
                    className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors text-left"
                  >
                    <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-sm font-medium text-primary-600 flex-1">Add hours</span>
                  </button>
                </div>
              ) : null}

              {/* Description */}
              {description && (
                <div className="px-5 py-4 border-b border-slate-100">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">About</p>
                  <p className="text-sm text-slate-700 leading-relaxed">{description}</p>
                </div>
              )}

              {/* Contact */}
              {(phone || website || canContribute) && (
                <div className="px-5 py-4 border-b border-slate-100 space-y-3">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Contact</p>
                  {/* Phone */}
                  {editingContact === 'phone' ? (
                    <div className="flex items-start gap-3">
                      <svg className="w-5 h-5 text-slate-400 flex-shrink-0 mt-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                      </svg>
                      <div className="flex-1 min-w-0">
                        <input
                          type="tel"
                          value={contactInput}
                          maxLength={50}
                          onChange={(e) => setContactInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') handleAddContact('phone') }}
                          placeholder="e.g. 094495 62674"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 text-slate-700"
                          autoFocus
                        />
                        <div className="flex gap-2 mt-2">
                          <button onClick={() => handleAddContact('phone')} disabled={savingContact || !contactInput.trim()}
                            className="flex-1 py-2 rounded-lg text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 transition-colors">
                            {savingContact ? 'Saving…' : 'Save'}
                          </button>
                          <button onClick={() => { setEditingContact(null); setContactInput('') }}
                            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-100 transition-colors">
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : phone ? (
                    <div className="flex items-center gap-2">
                      <a
                        href={`tel:${phone.replace(/\s/g, '')}`}
                        className="flex items-center gap-3 text-sm text-primary-600 hover:text-primary-700 flex-1 min-w-0"
                      >
                        <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                        </svg>
                        <span className="truncate">{phone}</span>
                      </a>
                      {canContribute && (
                        <button onClick={() => openContactEditor('phone', phone)} className="flex-shrink-0 p-1.5 text-slate-300 hover:text-primary-600 transition-colors" title="Edit phone number">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                        </button>
                      )}
                    </div>
                  ) : canContribute ? (
                    <button onClick={() => openContactEditor('phone')} className="flex items-center gap-3 text-sm text-primary-600 hover:text-primary-700 w-full text-left">
                      <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                      </svg>
                      <span className="font-medium">Add phone number</span>
                    </button>
                  ) : null}
                  {/* Website */}
                  {editingContact === 'website' ? (
                    <div className="flex items-start gap-3">
                      <svg className="w-5 h-5 text-slate-400 flex-shrink-0 mt-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
                      </svg>
                      <div className="flex-1 min-w-0">
                        <input
                          type="url"
                          value={contactInput}
                          maxLength={500}
                          onChange={(e) => setContactInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') handleAddContact('website') }}
                          placeholder="e.g. www.example.com"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 text-slate-700"
                          autoFocus
                        />
                        <div className="flex gap-2 mt-2">
                          <button onClick={() => handleAddContact('website')} disabled={savingContact || !contactInput.trim()}
                            className="flex-1 py-2 rounded-lg text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 transition-colors">
                            {savingContact ? 'Saving…' : 'Save'}
                          </button>
                          <button onClick={() => { setEditingContact(null); setContactInput('') }}
                            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-100 transition-colors">
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : website ? (
                    <div className="flex items-center gap-2">
                      <a
                        href={website.startsWith('http') ? website : `https://${website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-3 text-sm text-primary-600 hover:text-primary-700 flex-1 min-w-0"
                      >
                        <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
                        </svg>
                        <span className="truncate">{website.replace(/^https?:\/\//, '')}</span>
                      </a>
                      {canContribute && (
                        <button onClick={() => openContactEditor('website', website.replace(/^https?:\/\//, ''))} className="flex-shrink-0 p-1.5 text-slate-300 hover:text-primary-600 transition-colors" title="Edit website">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                        </button>
                      )}
                    </div>
                  ) : canContribute ? (
                    <button onClick={() => openContactEditor('website')} className="flex items-center gap-3 text-sm text-primary-600 hover:text-primary-700 w-full text-left">
                      <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
                      </svg>
                      <span className="font-medium">Add website</span>
                    </button>
                  ) : null}
                </div>
              )}

              {/* Quick facts */}
              {QUICK_FACTS[category] && (
                <div className="px-5 py-3 border-b border-slate-100">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Quick Facts</p>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_FACTS[category].map((fact) => (
                      <span key={fact} className="text-xs py-1 px-2.5 rounded-full bg-slate-100 text-slate-600 font-medium">{fact}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* Address */}
              <div className="px-5 py-4 border-b border-slate-100 space-y-3">
                <div className="flex items-start gap-3">
                  <svg className="w-5 h-5 text-slate-400 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  <div className="flex-1 min-w-0">
                    {addressLoading ? (
                      <div className="space-y-1.5">
                        <div className="h-3.5 bg-slate-100 rounded animate-pulse w-52" />
                        <div className="h-3 bg-slate-100 rounded animate-pulse w-36" />
                      </div>
                    ) : addrString ? (
                      <p className="text-sm text-slate-700 leading-relaxed">{addrString}</p>
                    ) : (
                      <p className="text-sm text-slate-400 italic">Address not available</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064" />
                  </svg>
                  <p className="text-xs text-slate-500 font-mono">{place.latitude.toFixed(6)}, {place.longitude.toFixed(6)}</p>
                </div>
              </div>

              {/* Contributor */}
              {!isOwner && !placeIsOsm && (place.user_name || place.userName) && (
                <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => place.userId && navigate(`/users/${place.userId}`)}
                    disabled={!place.userId}
                    className="flex items-center gap-3 text-left disabled:cursor-default group"
                  >
                    <div className="w-8 h-8 rounded-full bg-primary-100 flex items-center justify-center flex-shrink-0">
                      <span className="text-sm font-bold text-primary-700">{contributorName.charAt(0).toUpperCase()}</span>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Contributed by</p>
                      <p className="text-sm font-medium text-slate-700 group-enabled:group-hover:text-primary-600">{contributorName}</p>
                    </div>
                  </button>
                  {formattedDate && <p className="ml-auto text-xs text-slate-400">{formattedDate}</p>}
                </div>
              )}

              {/* Manage — user-added places only */}
              {isDbPlace && (
              <div className="border-b border-slate-100">
                <div className="px-5 pt-3 pb-1">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Manage</p>
                </div>
                <button onClick={() => setShowLabelInput((s) => !s)} className="w-full flex items-center gap-3 px-5 py-3 min-h-[44px] hover:bg-slate-50 transition-colors text-left" disabled={!currentUser}>
                  <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" /></svg>
                  <span className="text-sm font-medium text-slate-700 flex-1">{savedLabel ? 'Edit label' : 'Add a label'}</span>
                  {savedLabel && !showLabelInput && (
                    <span className="text-xs font-semibold text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full">{savedLabel}</span>
                  )}
                  <svg className={`w-4 h-4 text-slate-300 transition-transform ${showLabelInput ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                </button>
                {showLabelInput && (
                  <div className="px-5 pb-3 -mt-1">
                    <input type="text" value={labelInput} maxLength={60}
                      onChange={(e) => setLabelInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleSaveLabel() }}
                      placeholder="e.g. Home, Work, Favourite…"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 text-slate-700" autoFocus />
                    <div className="flex gap-2 mt-2">
                      <button onClick={handleSaveLabel} disabled={savingLabel}
                        className="flex-1 py-2 rounded-lg text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 transition-colors">
                        {savingLabel ? 'Saving…' : (labelInput.trim() ? 'Save label' : 'Remove label')}
                      </button>
                      <button onClick={() => { setShowLabelInput(false); setLabelInput(savedLabel || '') }}
                        className="px-4 py-2 rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-100 transition-colors">
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {(isOwner || currentUser?.isPlaceDeleteAdmin) && (
                  <button onClick={() => onEdit && onEdit(place)} className="w-full flex items-center gap-3 px-5 py-3 min-h-[44px] hover:bg-slate-50 transition-colors text-left">
                    <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                    <span className="text-sm font-medium text-slate-700">Edit place</span>
                  </button>
                )}
                {isDbPlace && (
                  <button
                    onClick={() => {
                      if (!currentUser) { showInfo('Please sign in to claim this business.'); return }
                      if (claimState.verified && !claimState.claimedByMe) { showInfo('This business has already been claimed.'); return }
                      setShowClaimModal(true)
                    }}
                    className="w-full flex items-center gap-3 px-5 py-3 min-h-[44px] hover:bg-slate-50 transition-colors text-left"
                  >
                    <svg className="w-5 h-5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-2 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
                    <span className="text-sm font-medium text-slate-700 flex-1">
                      {claimState.claimedByMe ? 'You own this business' : 'Claim this business'}
                    </span>
                    {claimState.verified && claimState.claimedByMe && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
                        Verified
                      </span>
                    )}
                    {!claimState.verified && claimState.claim?.status === 'pending' && (
                      <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">Pending</span>
                    )}
                    {!claimState.verified && claimState.claim?.status === 'rejected' && (
                      <span className="text-xs font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full">Rejected</span>
                    )}
                  </button>
                )}
              </div>
              )}

              {/* Nearby */}
              {(nearbyLoading || nearby.length > 0) && (
                <div className="border-b border-slate-100">
                  <div className="px-5 pt-3 pb-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Nearby Places</p>
                  </div>
                  {nearbyLoading ? (
                    <div className="px-5 pb-4 space-y-2">
                      {[1, 2].map((i) => (
                        <div key={i} className="flex gap-2 items-center">
                          <div className="w-9 h-9 rounded-xl bg-slate-100 animate-pulse flex-shrink-0" />
                          <div className="flex-1 space-y-1">
                            <div className="h-3 bg-slate-100 rounded animate-pulse w-32" />
                            <div className="h-2.5 bg-slate-100 rounded animate-pulse w-20" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="px-3 pb-3 flex gap-2 overflow-x-auto scrollbar-hide">
                      {nearby.map((np) => (
                        <button
                          key={np.id || `${np.latitude}-${np.longitude}`}
                          type="button"
                          onClick={() => onNearbySelect?.(np)}
                          className="flex-shrink-0 w-28 bg-slate-50 rounded-xl p-2.5 border border-slate-100 text-left hover:border-primary-200 hover:bg-primary-50/50 transition-colors touch-manipulation"
                        >
                          <div className="text-xl mb-1">{CATEGORY_ICONS[np.category] || '📍'}</div>
                          <p className="text-xs font-semibold text-slate-700 leading-tight line-clamp-2">{np.place_name_en || np.name}</p>
                          <p className="text-[10px] text-slate-400 mt-0.5 truncate">{np.category}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Delete — creator only (admins flagged via isPlaceDeleteAdmin) */}
              {mayDelete && onDelete && (
                <div className="px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4">
                  {formattedDate && (
                    <p className="text-xs text-slate-400 mb-3">
                      Added {formattedDate}
                      {isOwner ? ' · by you' : currentUser?.isPlaceDeleteAdmin ? ' · admin delete' : ''}
                    </p>
                  )}
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={deletingId === place.id}
                    className="w-full py-2.5 rounded-xl text-sm font-semibold bg-red-50 text-red-600 hover:bg-red-100 transition-colors border border-red-200 disabled:opacity-50"
                  >
                    {deletingId === place.id ? 'Deleting…' : 'Delete place'}
                  </button>
                </div>
              )}

              {/* Delete confirmation dialog */}
              {showDeleteConfirm && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" onClick={() => setShowDeleteConfirm(false)}>
                  <div className="absolute inset-0 bg-black/50" />
                  <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                        <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-slate-800">Delete this place?</h3>
                        <p className="text-xs text-slate-500 mt-0.5">This cannot be undone.</p>
                      </div>
                    </div>
                    <p className="text-sm text-slate-600 mb-5">
                      Are you sure you want to delete <span className="font-semibold">{name}</span> from the map?
                    </p>
                    <div className="flex gap-3">
                      <button
                        onClick={() => setShowDeleteConfirm(false)}
                        className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => { setShowDeleteConfirm(false); onDelete && onDelete(place.id) }}
                        disabled={deletingId === place.id}
                        className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50"
                      >
                        {deletingId === place.id ? 'Deleting…' : 'Yes, Delete'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── REVIEWS TAB ── */}
          {activeTab === 'reviews' && (
            <div className="pb-[env(safe-area-inset-bottom)]">
              {/* Rating summary */}
              {!reviewsLoading && (reviews.length > 0 || storedRating != null) && (
                <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-4">
                  <div className="text-center">
                    <p className="text-4xl font-bold text-slate-800">{displayRating ?? '—'}</p>
                    {displayRating != null && <StarRating value={Math.round(displayRating)} readonly />}
                    <p className="text-xs text-slate-400 mt-1">
                      {displayReviewCount} review{displayReviewCount !== 1 ? 's' : ''}
                    </p>
                  </div>
                  {reviews.length > 0 && (
                    <div className="flex-1 space-y-1">
                      {[5, 4, 3, 2, 1].map((star) => {
                        const cnt = reviews.filter((r) => r.rating === star).length
                        const pct = reviews.length ? (cnt / reviews.length) * 100 : 0
                        return (
                          <div key={star} className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-500 w-3">{star}</span>
                            <span className="text-amber-400 text-xs">★</span>
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-amber-400 rounded-full transition-all" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="text-[10px] text-slate-400 w-4">{cnt}</span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Google reviews */}
              {googleReviews.length > 0 && (
                <div className="border-b border-slate-100">
                  <div className="px-5 pt-3 pb-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">From Google</p>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {googleReviews.map((gr, idx) => (
                      <li key={idx} className="px-5 py-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-slate-800">{gr.author_name || 'Reviewer'}</p>
                            <StarRating value={gr.rating || 0} readonly />
                          </div>
                          {gr.relative_time_description && (
                            <p className="text-xs text-slate-400">{gr.relative_time_description}</p>
                          )}
                        </div>
                        {gr.text && (
                          <p className="mt-2 text-sm text-slate-600 leading-relaxed line-clamp-4">{gr.text}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Write / edit review */}
              {isDbPlace && currentUser && (!myReview || editingReview) && (
                <form onSubmit={handleSubmitReview} className="px-5 py-4 border-b border-slate-100">
                  <p className="text-sm font-semibold text-slate-700 mb-2">{editingReview ? 'Edit your review' : 'Write a review'}</p>
                  <div className="mb-3">
                    <StarRating value={reviewRating} onChange={setReviewRating} />
                  </div>
                  <textarea
                    value={reviewComment}
                    onChange={(e) => { setReviewComment(e.target.value); setReviewError(null) }}
                    placeholder="Share your experience (optional)…"
                    rows={3}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 text-slate-700 resize-none"
                  />
                  {reviewError && <p className="text-xs text-red-500 mt-1">{reviewError}</p>}
                  <div className="flex gap-2 mt-2">
                    <button
                      type="submit"
                      disabled={submittingReview || reviewRating === 0}
                      className="flex-1 py-2.5 rounded-lg text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 transition-colors"
                    >
                      {submittingReview ? 'Saving…' : (editingReview ? 'Update Review' : 'Submit Review')}
                    </button>
                    {editingReview && (
                      <button
                        type="button"
                        onClick={() => { setEditingReview(false); setReviewRating(0); setReviewComment(''); setReviewError(null) }}
                        className="px-4 py-2.5 rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-100 transition-colors"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              )}

              {/* Review list */}
              {reviewsLoading ? (
                <div className="px-5 py-6 space-y-4">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="space-y-2">
                      <div className="h-3 bg-slate-100 rounded animate-pulse w-24" />
                      <div className="h-3 bg-slate-100 rounded animate-pulse w-full" />
                      <div className="h-3 bg-slate-100 rounded animate-pulse w-3/4" />
                    </div>
                  ))}
                </div>
              ) : reviews.length === 0 && googleReviews.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-slate-400">
                  <span className="text-3xl mb-2">⭐</span>
                  <p className="text-sm font-medium">No reviews yet</p>
                  <p className="text-xs mt-1">Be the first to review this place!</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {reviews.map((review) => (
                    <li key={review.id} className="px-5 py-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-primary-100 flex items-center justify-center flex-shrink-0">
                            <span className="text-xs font-bold text-primary-700">
                              {(review.userName || 'U').charAt(0).toUpperCase()}
                            </span>
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-slate-800">{review.userName || 'Anonymous'}</p>
                            <StarRating value={review.rating} readonly />
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <p className="text-xs text-slate-400">
                            {new Date(review.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </p>
                          {review.userId === currentUser?.id && !editingReview && (
                            <button
                              onClick={() => handleStartEditReview(review)}
                              className="p-1 text-slate-300 hover:text-primary-600 transition-colors"
                              title="Edit your review"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                              </svg>
                            </button>
                          )}
                          {review.userId === currentUser?.id && (
                            <button
                              onClick={() => handleDeleteReview(review.id)}
                              disabled={deletingReviewId === review.id}
                              className="p-1 text-slate-300 hover:text-red-500 transition-colors disabled:opacity-50"
                              title="Delete your review"
                            >
                              {deletingReviewId === review.id ? <span className="text-xs">…</span> : (
                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                      {review.comment && <p className="mt-2 text-sm text-slate-600 leading-relaxed">{review.comment}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ── PHOTOS TAB ── */}
          {activeTab === 'photos' && (
            <div className="pb-[env(safe-area-inset-bottom)]">
              {isDbPlace && currentUser && (
                <div className="px-5 py-4 border-b border-slate-100">
                  <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoFile} />
                  <button
                    onClick={() => photoInputRef.current?.click()}
                    disabled={uploadingPhoto}
                    className="w-full py-2.5 rounded-xl text-sm font-semibold border-2 border-dashed border-primary-300 text-primary-600 hover:bg-primary-50 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {uploadingPhoto ? (
                      <><div className="w-4 h-4 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" /> Uploading…</>
                    ) : (
                      <><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg> Add Photo</>
                    )}
                  </button>
                  {photoError && <p className="text-xs text-red-500 mt-2 text-center">{photoError}</p>}
                </div>
              )}

              {photosLoading && heroPhotos.length === 0 ? (
                <div className="grid grid-cols-3 gap-1 p-3">
                  {[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="aspect-square bg-slate-100 rounded-lg animate-pulse" />)}
                </div>
              ) : heroPhotos.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-slate-400">
                  <span className="text-3xl mb-2">📷</span>
                  <p className="text-sm font-medium">No photos yet</p>
                  <p className="text-xs mt-1">Be the first to add a photo!</p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1 p-3">
                  {heroPhotos.map((photoUrl, idx) => (
                    <div key={`${photoUrl}-${idx}`} className="relative aspect-square group">
                      <img
                        src={photoUrl}
                        alt={`Photo ${idx + 1}`}
                        className="w-full h-full object-cover rounded-lg cursor-pointer"
                        onClick={() => setLightboxPhoto(photoUrl)}
                        loading="lazy"
                      />
                    </div>
                  ))}
                </div>
              )}
              {photos.length > 0 && isDbPlace && (
                <div className="px-3 pb-3">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider px-2 mb-2">Your uploads</p>
                  <div className="grid grid-cols-3 gap-1">
                    {photos.map((photo) => (
                      <div key={photo.id} className="relative aspect-square group">
                        <img
                          src={photo.dataUrl}
                          alt={photo.caption || 'Place photo'}
                          className="w-full h-full object-cover rounded-lg cursor-pointer"
                          onClick={() => setLightboxPhoto(photo.dataUrl)}
                          loading="lazy"
                          decoding="async"
                        />
                        {photo.userId === currentUser?.id && (
                          <button
                            onClick={() => handleDeletePhoto(photo.id)}
                            disabled={deletingPhotoId === photo.id}
                            className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-50"
                          >
                            {deletingPhotoId === photo.id ? <span className="text-[9px]">…</span> : (
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                            )}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── HISTORY TAB ── */}
          {activeTab === 'history' && (
            <PlaceHistoryTab placeId={place.id} isDbPlace={isDbPlace} />
          )}
        </div>
      </div>
    </>
  )
}

