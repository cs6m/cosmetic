import { demoKey, demoMode } from "../../lib/demoMode"
import { useState } from "react"
import { Plus } from "lucide-react"
import { customerStats, deleteCustomer, hashPassword, money, ordersForCustomer, PERMISSIONS, removeMember, saveCustomer, saveMember, setCustomerBan } from "../../data/adminDb"
import { governorateLabel } from "../../checkout"
import { useAdmin } from "../context"
import { ConfirmDialog, explain, Field, formatWhen, GhostButton, Modal, PageHead, Panel, PrimaryButton, Select, StatusPill, TextInput } from "../ui"

const STAFF_PERMS = PERMISSIONS.filter((item) => item !== "team")

export default function People() {
  const { db, t, language, notify, can, user, open } = useAdmin()
  const [tab, setTab] = useState(can("customers") ? "customers" : "team")
  const [customer, setCustomer] = useState(null)
  const [member, setMember] = useState(null)
  const [error, setError] = useState("")
  const [removeId, setRemoveId] = useState(null)

  const savePerson = () => {
    const result = saveCustomer(customer, customer.id || null)
    if (!result.ok) {
      setError(explain(t, result))
      return
    }
    notify(t("saved"))
    setCustomer(null)
  }

  const saveTeam = async () => {
    let passwordHash = member.passwordHash
    if (!demoMode && member.password) passwordHash = await hashPassword(member.password)
    const result = saveMember({ ...member, passwordHash, active: member.active !== false }, member.id || null)
    if (!result.ok) {
      setError(explain(t, result))
      return
    }
    notify(t("memberSaved"))
    setMember(null)
  }

  return (
    <div className="space-y-5">
      <PageHead
        title={t("people")}
        text={tab === "team" ? t("teamLead") : t("customerLead")}
        action={
          tab === "customers" && can("customers") ? (
            <PrimaryButton
              onClick={() => {
                setError("")
                setCustomer({ name: "", email: "", phone: "", city: "" })
              }}
            >
              <Plus size={16} /> {t("addCustomer")}
            </PrimaryButton>
          ) : tab === "team" && can("team") ? (
            <PrimaryButton
              onClick={() => {
                setError("")
                setMember({ name: "", email: "", role: "staff", active: true, password: "", permissions: ["overview", "orders"] })
              }}
            >
              <Plus size={16} /> {t("team")}
            </PrimaryButton>
          ) : null
        }
      />

      <div className="flex gap-2">
        {can("customers") && (
          <button type="button" onClick={() => setTab("customers")} className={`rounded-full px-3.5 py-2 text-sm ${tab === "customers" ? "bg-[#c6a15b] text-[#2a1c16]" : "bg-[#1b1613] text-[#e7d3c4]"}`}>
            {t("customers")}
          </button>
        )}
        {can("team") && (
          <button type="button" onClick={() => setTab("team")} className={`rounded-full px-3.5 py-2 text-sm ${tab === "team" ? "bg-[#c6a15b] text-[#2a1c16]" : "bg-[#1b1613] text-[#e7d3c4]"}`}>
            {t("team")}
          </button>
        )}
      </div>

      {tab === "customers" && can("customers") && (
        <div className="grid gap-3">
          {db.customers
            .filter((item) => item.id !== "guest-store")
            .map((person) => {
              const stats = customerStats(db, person.id)
              return (
                <Panel key={person.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-start"
                    onClick={() => {
                      setError("")
                      setCustomer(person)
                    }}
                  >
                    <p className="font-medium">
                      {person.name} {person.isBanned && <span className="text-xs text-[#f0c2b8]">· {t("banned")}</span>}
                    </p>
                    <p className="text-xs text-[#b5a194]">
                      {person.email} · {person.city}
                    </p>
                  </button>
                  <div className="text-sm text-[#e7d3c4]">
                    <p>{formatWhen(person.registeredAt, language)}</p>
                    <p className="text-xs text-[#b5a194]">
                      {stats.orders} {t("ordersCount")} · {money(stats.spent, language)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <GhostButton
                      onClick={() => {
                        const result = setCustomerBan(person.id, !person.isBanned)
                        notify(result.ok ? t("saved") : explain(t, result))
                      }}
                    >
                      {person.isBanned ? t("unbanCustomer") : t("banCustomer")}
                    </GhostButton>
                    <GhostButton className="text-[#f0c2b8]" onClick={() => setRemoveId(person.id)}>
                      {t("deleteCustomer")}
                    </GhostButton>
                    <GhostButton
                      onClick={() => {
                        setError("")
                        setCustomer(person)
                      }}
                    >
                      {t("edit")}
                    </GhostButton>
                  </div>
                </Panel>
              )
            })}
        </div>
      )}

      {tab === "team" && can("team") && (
        <div className="space-y-4">
          <div className="grid gap-3">
            {db.team.map((person) => (
              <Panel key={person.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {person.name} {person.email === user.email && <span className="text-xs text-[#e4c99a]">· {t("you")}</span>}
                  </p>
                  <p className="text-xs text-[#b5a194]">
                    {person.email} · {person.role === "admin" ? t("adminRole") : t("staffRole")}
                    {!person.active && ` · ${t("inactive")}`}
                  </p>
                </div>
                <p className="max-w-xs text-xs text-[#b5a194]">
                  {person.role === "admin" ? t("fullAccess") : person.permissions.map((item) => t(permKey(item))).join(" · ")}
                </p>
                <div className="flex gap-2">
                  <GhostButton
                    onClick={() => {
                      setError("")
                      setMember({ ...person, password: "" })
                    }}
                  >
                    {t("edit")}
                  </GhostButton>
                  <GhostButton
                    onClick={() => {
                      const result = removeMember(person.id)
                      notify(result.ok ? t("saved") : explain(t, result))
                    }}
                  >
                    {t("remove")}
                  </GhostButton>
                </div>
              </Panel>
            ))}
          </div>
          <Panel className="p-4">
            <h2 className="text-sm text-[#e7d3c4]">{t("audit")}</h2>
            <ul className="mt-3 space-y-2">
              {(db.audit || []).slice(0, 8).map((entry) => (
                <li key={entry.at + entry.message} className="flex flex-wrap justify-between gap-2 text-xs text-[#b5a194]">
                  <span>{entry.message}</span>
                  <span>
                    {entry.email} · {formatWhen(entry.at, language)}
                  </span>
                </li>
              ))}
              {(db.audit || []).length === 0 && <li className="text-sm text-[#b5a194]">{t("noResults")}</li>}
            </ul>
          </Panel>
        </div>
      )}

      {removeId && (
        <ConfirmDialog
          text={t("confirmDeleteCustomer")}
          onCancel={() => setRemoveId(null)}
          onConfirm={() => {
            const result = deleteCustomer(removeId)
            notify(result.ok ? t("saved") : explain(t, result))
            if (result.ok && customer?.id === removeId) setCustomer(null)
            setRemoveId(null)
          }}
        />
      )}

      {customer && (
        <Modal title={customer.id ? t("edit") : t("addCustomer")} onClose={() => setCustomer(null)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("name")}>
              <TextInput value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} />
            </Field>
            <Field label={t("email")}>
              <TextInput value={customer.email} onChange={(event) => setCustomer({ ...customer, email: event.target.value })} />
            </Field>
            <Field label={t("phone")}>
              <TextInput value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} />
            </Field>
            <Field label={t("city")}>
              <TextInput value={customer.city} onChange={(event) => setCustomer({ ...customer, city: event.target.value })} />
            </Field>
          </div>
          {error && <p className="mt-3 text-sm text-[#f0c2b8]">{error}</p>}
          {customer.id && <CustomerHistory customerId={customer.id} db={db} t={t} language={language} open={open} />}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {customer.id && customer.id !== "guest-store" && (
              <>
                <GhostButton
                  onClick={() => {
                    const result = setCustomerBan(customer.id, !customer.isBanned)
                    if (!result.ok) {
                      setError(explain(t, result))
                      return
                    }
                    notify(t("saved"))
                    setCustomer({ ...customer, isBanned: !customer.isBanned })
                  }}
                >
                  {customer.isBanned ? t("unbanCustomer") : t("banCustomer")}
                </GhostButton>
                <GhostButton className="text-[#f0c2b8]" onClick={() => setRemoveId(customer.id)}>
                  {t("deleteCustomer")}
                </GhostButton>
              </>
            )}
            <GhostButton onClick={() => setCustomer(null)}>{t("cancel")}</GhostButton>
            <PrimaryButton onClick={savePerson}>{t("save")}</PrimaryButton>
          </div>
        </Modal>
      )}

      {member && (
        <Modal title={member.id ? t("edit") : t("team")} onClose={() => setMember(null)}>
          <div className="grid gap-3">
            <Field label={t("name")}>
              <TextInput value={member.name} onChange={(event) => setMember({ ...member, name: event.target.value })} />
            </Field>
            <Field label={t("email")}>
              <TextInput value={member.email} onChange={(event) => setMember({ ...member, email: event.target.value })} />
            </Field>
            <Field label={t("role")}>
              <Select value={member.role} onChange={(event) => setMember({ ...member, role: event.target.value })}>
                <option value="admin">{t("adminRole")}</option>
                <option value="staff">{t("staffRole")}</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={member.active !== false} onChange={(event) => setMember({ ...member, active: event.target.checked })} />
              {t("activeUser")}
            </label>
            {!demoMode && <Field label={t("newPassword")}>
              <TextInput type="password" value={member.password || ""} placeholder={member.id ? t("resetHint") : t("passwordRule")} onChange={(event) => setMember({ ...member, password: event.target.value })} />
            </Field>}
            {member.role === "admin" ? (
              <p className="text-sm text-[#e4c99a]">{t("fullAccess")}</p>
            ) : (
              <fieldset>
                <legend className="mb-2 text-xs text-[#b5a194]">{t("permissions")}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {STAFF_PERMS.map((perm) => (
                    <label key={perm} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={(member.permissions || []).includes(perm)}
                        onChange={(event) => {
                          const current = new Set(member.permissions || [])
                          if (event.target.checked) current.add(perm)
                          else current.delete(perm)
                          setMember({ ...member, permissions: [...current] })
                        }}
                      />
                      {t(permKey(perm))}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          {error && <p className="mt-3 text-sm text-[#f0c2b8]">{error}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <GhostButton onClick={() => setMember(null)}>{t("cancel")}</GhostButton>
            <PrimaryButton onClick={saveTeam}>{t("save")}</PrimaryButton>
          </div>
        </Modal>
      )}
    </div>
  )
}

function CustomerHistory({ customerId, db, t, language, open }) {
  const [opened, setOpened] = useState(null)
  const person = db.customers.find((item) => item.id === customerId)
  const orders = ordersForCustomer(db, person)
  const spent = orders.filter((order) => order.status !== "returned").reduce((sum, order) => sum + Number(order.total || 0), 0)
  const show = (orderId) => {
    try {
      sessionStorage.setItem(demoKey("glowora-focus-order"), orderId)
    } catch {
      /* orders page still opens */
    }
    open("orders")
  }
  return (
    <div className="mt-4 space-y-3">
      <div className="rounded-2xl bg-[#120f0d] px-3 py-3">
        <p className="text-xs text-[#b5a194]">{t("lifetimeSpend")}</p>
        <p className="mt-1 font-serif text-2xl text-[#e4c99a]">{money(spent, language)}</p>
      </div>
      {orders.length === 0 && <p className="text-sm text-[#b5a194]">{t("noResults")}</p>}
      {orders.map((order) => (
        <div key={order.id} className="rounded-2xl bg-[#120f0d] p-3">
          <button type="button" className="flex w-full items-center justify-between gap-3 text-start" onClick={() => setOpened(opened === order.id ? null : order.id)}>
            <span>
              <span className="block text-sm">{order.id}</span>
              <span className="text-xs text-[#b5a194]">{governorateLabel(order.customer?.city, language) || order.customer?.city || ""}</span>
            </span>
            <span className="text-end">
              <StatusPill status={order.status} label={t(order.status)} />
              <span className="mt-1 block text-sm">{money(order.total, language)}</span>
            </span>
          </button>
          {opened === order.id && (
            <div className="mt-3 space-y-2 border-t border-[#3a2d26] pt-3 text-sm">
              <p>{order.customer?.name} · {order.customer?.phone}</p>
              <ul className="space-y-1 text-[#e7d3c4]">
                {(order.items || []).map((item) => (
                  <li key={item.id}>{language === "ar" ? item.nameAr || item.name : item.name} × {item.qty}</li>
                ))}
              </ul>
              <p className="text-xs text-[#b5a194]">{t("subtotal")} {money(order.subtotal || 0, language)} · {t("shipping")} {money(order.shipping || 0, language)}</p>
              {order.status === "returned" && order.returnReason && <p className="text-sm text-[#f0c2b8]">{t("returnReason")}: {order.returnReason}</p>}
              <GhostButton onClick={() => show(order.id)}>{t("orders")}</GhostButton>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function permKey(perm) {
  return (
    {
      overview: "overviewPerm",
      orders: "ordersPerm",
      products: "productsPerm",
      "products.delete": "deletePerm",
      categories: "categoriesPerm",
      customers: "customersPerm",
      settings: "settingsPerm",
      reviews: "reviewsPerm",
      brands: "brandsPerm",
    }[perm] || perm
  )
}
